// Worker-side helper for the request/response protocol used by ai-client.js.
//
//   import { serve, withTransfer } from './worker-kit.js';
//   serve({
//       async load({ model }, ctx) { ctx.status('Loading…'); ... return { device }; },
//       async run({ pixels }, ctx) { ...; return withTransfer({ pixels }, [pixels]); }
//   });
//
// Each handler receives the request payload and a context with status(), progress(), event(),
// download (a Transformers.js progress_callback) and cancelled().

const TRANSFER = Symbol('transfer');

export function withTransfer(result, transfer) {
    return { [TRANSFER]: true, result, transfer };
}

const cancelledIds = new Set();

export function serve(handlers) {
    self.onmessage = async ({ data }) => {
        const { id, type, ...payload } = data;
        if (type === 'cancel') {
            cancelledIds.add(payload.target);
            return;
        }
        const ctx = {
            status: message => self.postMessage({ id, type: 'status', message }),
            progress: (loaded, total) => self.postMessage({ id, type: 'progress', loaded, total }),
            event: value => self.postMessage({ id, type: 'event', value }),
            download: (event) => {
                if (event.status === 'progress_total') self.postMessage({ id, type: 'progress', loaded: event.loaded, total: event.total });
            },
            cancelled: () => cancelledIds.has(id)
        };
        try {
            const handler = handlers[type];
            if (!handler) throw new Error(`Unknown request: ${type}`);
            const output = await handler(payload, ctx);
            if (output && output[TRANSFER]) self.postMessage({ id, type: 'result', result: output.result }, output.transfer);
            else self.postMessage({ id, type: 'result', result: output });
        } catch (error) {
            self.postMessage({ id, type: 'error', message: error?.message || String(error), cancelled: cancelledIds.has(id) });
        } finally {
            cancelledIds.delete(id);
        }
    };
}

// Models that run on a GPU need an adapter with shader-f16 for fp16/q4f16 weights.
export async function gpuInfo() {
    try {
        const adapter = await navigator.gpu?.requestAdapter();
        return adapter ? { available: true, f16: adapter.features.has('shader-f16') } : { available: false, f16: false };
    } catch {
        return { available: false, f16: false };
    }
}
