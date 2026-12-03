import { isNullOrUndefined } from './utils';

/** Echo's authorize function per ably client: only clients Echo created go through the pre-attach authorize. */
const authorizers = new WeakMap<object, Function>();

/** RealtimeChannel prototypes whose _attach is patched; each ably build (node, browser, debug, ...) has its own. */
const patchedPrototypes = new WeakSet<object>();

const PROBE_CHANNEL = 'dummy';

/**
 * Modifies existing channel attach with custom authz implementation, for the given client only.
 *
 * Only attaches that go through RealtimeChannel._attach are authorized first: channel.attach() (and so subscribe(),
 * presence.subscribe(), presence.enter() on an initialized channel, Echo's 40160 recovery), a suspended channel
 * re-attached when the connection becomes active, and ably's decode-failure recovery. ably re-attaches some
 * channels internally without _attach, so they send ATTACH with the connection's current token and skip this step:
 * - attached channels when the connection becomes active again, resumed or not (Channels.onTransportActive);
 * - attaching channels re-sending their ATTACH after a reconnect (checkPendingState);
 * - a server DETACHED on an attached or suspended channel (RTL13a);
 * - the retry timer of a suspended channel (RTL13b);
 * - channel.setOptions() that needs a re-attach (RTL16a).
 * ably's re-entry of its own presence members after a re-attach (RTP17) is not an attach. If the token no longer
 * has the channel's capability, such a re-attach fails with 40160 and AblyAuth.onChannelFailed re-authorizes
 * private and presence channels.
 */
export const beforeChannelAttach = (ablyClient, authorize: Function) => {
    const probeExisted = !!ablyClient.channels.all?.[PROBE_CHANNEL];
    const probe = ablyClient.channels.get(PROBE_CHANNEL);
    const prototype = Object.getPrototypeOf(probe);
    authorizers.set(probe.client ?? ablyClient, authorize);
    if (!probeExisted) {
        ablyClient.channels.release?.(PROBE_CHANNEL); // the probe was only needed to reach the prototype
    }
    patchPrototype(prototype, true);
};

/**
 * Patches a RealtimeChannel prototype once: its `_attach` waits for a detach that Echo started when it left the
 * channel, and (for clients Echo registered an authorizer for) authorizes first. A client Echo did not create is
 * otherwise untouched: only an Echo-set `pendingDetach` makes its attach wait.
 */
const patchPrototype = (prototype: any, warn: boolean) => {
    if (patchedPrototypes.has(prototype)) {
        return;
    }
    const internalAttach = prototype._attach;
    if (isNullOrUndefined(internalAttach)) {
        if (warn) {
            console.warn('Failed to enable authorize for pre-attach, please check for right library version');
        }
        return;
    }
    function customInternalAttach(forceReattach, attachReason, errCallback) {
        if (this.pendingDetach) {
            // Echo left this channel and the DETACH is still in flight, and the same Ably channel object is attached
            // again (a leave followed by a join of the same name). Attaching now would let the server's DETACHED answer
            // arrive while attaching: the channel would go `suspended` and report an error. So wait for the detach.
            if (this.authorizing) {
                (this._pendingAttachCbs ??= []).push(errCallback); // already waiting: settle with that attempt
                return;
            }
            this.authorizing = true;
            const resume = () => {
                this.authorizing = false;
                const queued = this._pendingAttachCbs ?? [];
                this._pendingAttachCbs = [];
                if (this.cancelAuthorizedAttach) {
                    // Echo left the channel again while waiting; don't attach it now
                    this.cancelAuthorizedAttach = false;
                    const error = Object.assign(
                        new Error(`Attach of ${this.name} cancelled: the channel was left while its detach was pending`),
                        { cancelledByEcho: true }
                    );
                    if (errCallback) {
                        errCallback(error);
                    } else {
                        console.error(`channel ${this.name} attach error => ${error}`);
                    }
                    queued.forEach((cb) => cb?.(error));
                    return;
                }
                customInternalAttach.call(this, forceReattach, attachReason, errCallback);
                queued.forEach((cb) => customInternalAttach.call(this, false, attachReason, cb));
            };
            this.pendingDetach.then(resume, resume);
            return;
        }
        const authorizeChannel = authorizers.get(this.client);
        if (!authorizeChannel) {
            // a client Echo doesn't own (e.g. the app's own createClient() from the same build): ably's attach, unchanged
            internalAttach.call(this, forceReattach, attachReason, errCallback);
            return;
        }
        if (this.authorizing) {
            (this._pendingAttachCbs ??= []).push(errCallback); // P1: don't drop, settle after authorize
            return;
        }
        this.authorizing = true;
        let settled = false;
        const done = (error) => {
            if (settled) return; // authorizeChannel must call back once; ignore a second call
            settled = true;
            this.authorizing = false;
            if (this.cancelAuthorizedAttach) {
                // T17: Echo left the channel while it was authorizing; don't attach it now
                this.cancelAuthorizedAttach = false;
                error = error ?? new Error(`Attach of ${this.name} cancelled: the channel was left while authorizing`);
            }
            // Callers queued meanwhile settle with this attempt's outcome. Their attach() promises already have a
            // rejection handler (see the attach() wrapper below), so an ably-internal fire-and-forget attach()
            // (presence.enter/update on an 'initialized' channel, RTP8d) can't become an unhandled rejection (T18).
            const pending = this._pendingAttachCbs ?? [];
            this._pendingAttachCbs = [];
            if (error) {
                if (errCallback) {
                    errCallback(error);
                } else {
                    console.error(`channel ${this.name} auth error => ${error}`);
                }
                pending.forEach((cb) => cb?.(error));
                return;
            }
            // A throw from the library's attach must settle the callers here: after an asynchronous authorization nothing
            // else would (the authorizer's promise chain only logs it), and the queue is already cleared.
            try {
                internalAttach.call(this, forceReattach, attachReason, errCallback);
            } catch (e) {
                if (errCallback) {
                    errCallback(e);
                } else {
                    console.error(`channel ${this.name} attach error => ${e}`);
                }
                pending.forEach((cb) => cb?.(e));
                return;
            }
            // while 'attaching', internalAttach only registers another once-listener; no second ATTACH is sent
            pending.forEach((cb) => {
                try {
                    internalAttach.call(this, false, attachReason, cb);
                } catch (e) {
                    cb?.(e);
                }
            });
        };
        try {
            authorizeChannel(this, done);
        } catch (e) {
            if (settled) throw e; // thrown after done() ran (e.g. by the library's attach): surface it, as before
            done(e); // T8: a sync throw must not leave `authorizing` stuck
        }
    }
    prototype._attach = customInternalAttach;

    // An attach() called while its channel authorizes is queued (above), and one that starts an authorization waits
    // for it. Give either promise a rejection handler before returning it: callers that await it still get the
    // rejection, but a caller that ignores it, like ably's own presence.enter/update on an 'initialized' or
    // 'detached' channel, can't raise an unhandled rejection (T18).
    const internalAttachPromise = prototype.attach;
    if (typeof internalAttachPromise === 'function') {
        prototype.attach = function attach(...args) {
            const wasAuthorizing = !!this.authorizing;
            const result = internalAttachPromise.apply(this, args);
            const authorizing = wasAuthorizing || !!this.authorizing; // queued, or started a pending authorization
            if (authorizing && typeof result?.catch === 'function') {
                if (authorizers.has(this.client)) {
                    result.catch(() => undefined);
                } else {
                    // a client Echo did not create: hand back a promise whose rejection counts as handled only when it
                    // is Echo's own cancel of an attach that waited for a detach. Any other failure reaches a caller
                    // that ignores the promise, and a caller that handles it gets no second report.
                    const returned: Promise<unknown> = new Promise((resolve, reject) => {
                        result.then(resolve, (error) => {
                            reject(error);
                            if (error?.cancelledByEcho) {
                                returned.catch(() => undefined);
                            }
                        });
                    });
                    return returned;
                }
            }
            return result;
        };
    }
    patchedPrototypes.add(prototype);
};

/**
 * Makes the attach of this channel wait for a detach Echo started when it left the same name, whatever created the
 * client (also a client passed as `options.client`, which has no AblyAuth and so no pre-attach authorize).
 * Idempotent; a channel object without an internal `_attach` (a test double) is left alone.
 */
export const ensureDetachAwareAttach = (channel: any) => {
    const prototype = Object.getPrototypeOf(channel);
    if (!prototype || prototype === Object.prototype) {
        return;
    }
    patchPrototype(prototype, false);
};
