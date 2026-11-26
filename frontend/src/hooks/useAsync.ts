import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";

export interface AsyncState<T> { data?: T; error?: ApiError; loading: boolean; reload: () => void }

/** So'rovni deps o'zgarganda qayta yuboradi, eskisini bekor qiladi; yangilanish paytida eski ma'lumotni saqlaydi. */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[], enabled = true): AsyncState<T> {
  const [state, setState] = useState<{ data?: T; error?: ApiError; loading: boolean }>({ loading: enabled });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (!enabled) { setState((s) => ({ ...s, loading: false })); return; }
    const ctl = new AbortController();
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fnRef.current(ctl.signal).then(
      (data) => { if (!ctl.signal.aborted) setState({ data, loading: false }); },
      (e: unknown) => {
        if (ctl.signal.aborted || (e as Error).name === "AbortError") return;
        setState((s) => ({ ...s, loading: false, error: e instanceof ApiError ? e : new ApiError(0, "ERROR", "Xatolik yuz berdi.") }));
      },
    );
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, tick]);

  return { ...state, reload: useCallback(() => setTick((t) => t + 1), []) };
}
