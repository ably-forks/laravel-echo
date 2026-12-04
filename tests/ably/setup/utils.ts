import { httpRequestAsync} from '../../../src/channel/ably/utils';
export { toBase64UrlEncoded } from '../../../src/channel/ably/utils';

const safeAssert = (assertions: Function, done: Function, finalAssertion = false) => {
    try {
        assertions();
        if (finalAssertion) {
            done();
        }
    } catch (err) {
        done(err);
    }
};

export const execute = (fn: Function, times: number) => {
    while (times--) {
        fn();
    }
};

export const httpPostAsync = async (url: string, postData: any, timeoutMs?: number) => {
    postData = JSON.stringify(postData);
    let postOptions = {
        uri: url,
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: postData,
    };
    return await httpRequestAsync(postOptions, timeoutMs);
};

export const httpDeleteAsync = async (url: string, headers: any) => {
    let deleteOptions = {
        uri: url,
        method: 'DELETE',
        headers,
    };
    return await httpRequestAsync(deleteOptions);
};

/** Closes an Echo client's Ably connection and resolves once it is closed (or already closed/failed). */
export const closeConnection = (echo: { disconnect: () => void; connector: { ably: any } }) =>
    new Promise<void>((resolve) => {
        const connection = echo.connector.ably.connection;
        if (['closed', 'failed'].includes(connection.state)) {
            resolve();
            return;
        }
        connection.once('closed', () => resolve());
        echo.disconnect();
    });

/**
 * Resolves once the channel's presence set, after the sync, contains `clientId`; it re-checks on every presence
 * message. Call it once the channel is attached (get() would otherwise attach it outside Echo's authorization).
 */
export const presenceMember = (channel: any, clientId: string) =>
    new Promise<void>((resolve, reject) => {
        let done = false;
        const check = async () => {
            const members = await channel.presence.get(); // waits for the sync
            if (!done && members.some((m: { clientId: string }) => m.clientId === clientId)) {
                done = true;
                channel.presence.unsubscribe(onMessage);
                resolve();
            }
        };
        const onMessage = () => {
            check().catch(reject);
        };
        channel.presence.subscribe(onMessage).catch(reject);
        check().catch(reject);
    });

export default safeAssert;
