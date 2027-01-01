import { compare } from './text-diff-core.js';

self.onmessage = ({ data }) => {
    try {
        const result = compare(data.a, data.b, data.options);
        self.postMessage({ id: data.id, result }, result.rows ? [result.rows.buffer] : []);
    } catch (error) {
        self.postMessage({ id: data.id, error: String(error?.message || error) });
    }
};
