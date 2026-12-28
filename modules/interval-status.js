// The same count used by the automatic scheduler, with a separate blocked state
// for a failed interval. The UI never suggests a full rebuild.
export function intervalStatus({ interval, available, failed = false, processing = false, busy = false, enabled = true }) {
    const size = Math.max(1, Math.min(100, Math.floor(Number(interval) || 5)));
    const pending = Math.max(0, Math.floor(Number(available) || 0));
    const remaining = Math.max(0, size - pending);
    const mode = processing ? 'working' : failed ? 'error' : !enabled ? 'off' : remaining === 0 ? 'ready' : 'waiting';
    return {
        remaining,
        mode,
        failed: Boolean(failed),
        action: failed ? 'retry' : 'check',
        disabled: Boolean(processing || busy || (!failed && (!enabled || pending === 0))),
    };
}

export const statusPlacement = value => value === 'top' ? 'top' : 'composer';
