/**
 * 拖拽绑定 + 触摸反馈
 *
 * 移植自 UI Moments (MIT) · 作者：观默 (Guanmo)
 * https://github.com/guanmo-ai/ui-moments
 *
 * 处理了手写拖拽最容易踩的四个坑：
 *  - 触摸端横向滑动要先赢过竖向滚动，否则页面会跟着滚
 *  - pointer capture，指针移出元素后仍然跟手
 *  - 采样最近 100ms 的速度，用于松手后的动量交接
 *  - SVG 子元素隐式捕获导致的拖拽卡死
 */

/* ============================================================
 * 3. 触摸震动反馈
 * 只在触摸设备上触发，鼠标不震 —— 避免桌面端出现无意义反馈。
 * ============================================================ */
export function vibrateOnTouch(event?: { pointerType?: string } | null): void {
  if (event?.pointerType === 'touch') navigator.vibrate?.(10);
}

/* ============================================================
 * 4. 拖拽绑定（这套代码里最值钱的部分）
 *
 * 处理了手写拖拽最容易踩的坑：
 *  - 触摸端横向滑动要先赢过竖向滚动，否则页面会跟着滚
 *  - 用 pointer capture，指针移出元素后仍然跟手
 *  - 采样最近 100ms 的速度，用于松手后的动量交接
 *  - 处理了 SVG 子元素隐式捕获导致的拖拽卡死
 *  - 页面隐藏/失焦/右键时安全结束
 * ============================================================ */
export interface DragCallbacks {
  start?: (event: PointerEvent) => boolean | void;
  move?: (event: PointerEvent) => void;
  end?: (
    event: Event,
    info: { released: boolean; vx: number; vy: number },
  ) => void;
}

export interface DragOptions {
  /** 只处理横向拖拽（纵向交给页面滚动） */
  horizontal?: boolean;
  /** 原生拖拽：不做 pointer capture，也不抢焦点 */
  native?: boolean;
}

export function bindDrag(
  handle: HTMLElement | SVGElement,
  { start, move, end, horizontal = false, native = false }: DragCallbacks & DragOptions,
): void {
  const view = handle.ownerDocument.defaultView;
  const doc = handle.ownerDocument;
  if (!view) return;

  let active: AbortController | undefined;

  handle.addEventListener('pointerdown', (downEvent) => {
    const event = downEvent as PointerEvent;
    if (active || event.button !== 0 || !event.isPrimary || event.ctrlKey) return;

    const listeners = new AbortController();
    const options: AddEventListenerOptions = {
      signal: listeners.signal,
      capture: true,
    };
    const origin = event;
    const pendingTouch = horizontal && event.pointerType === 'touch' && !native;
    let started = false;
    let samples = [{ x: event.clientX, y: event.clientY, time: event.timeStamp }];
    active = listeners;

    function begin(): boolean {
      if (start?.(origin) === false) return false;
      started = true;
      (handle as HTMLElement).dataset.pointerActive = '';
      if (!native) {
        (handle as HTMLElement).focus({ preventScroll: true });
        (handle as HTMLElement).setPointerCapture(origin.pointerId);
      }
      return true;
    }

    function finish(event: Event, released = false): void {
      if (active !== listeners) return;
      active = undefined;
      listeners.abort();
      if (!started) return;

      delete (handle as HTMLElement).dataset.pointerActive;
      if (!native && (handle as HTMLElement).hasPointerCapture(origin.pointerId)) {
        (handle as HTMLElement).releasePointerCapture(origin.pointerId);
      }

      const last = samples[samples.length - 1];
      const first = samples[0];
      const age = released ? (event as PointerEvent).timeStamp - last.time : Infinity;
      const seconds = Math.max(0.008, (last.time - first.time) / 1000);
      const weight = Math.max(0, 1 - age / 100);

      end?.(event, {
        released,
        vx: ((last.x - first.x) * weight) / seconds,
        vy: ((last.y - first.y) * weight) / seconds,
      });
    }

    if (!pendingTouch && !begin()) return finish(event);
    if (!native && event.pointerType === 'mouse') event.preventDefault();

    view.addEventListener(
      'pointermove',
      (moveEvent) => {
        const ev = moveEvent as PointerEvent;
        if (ev.pointerId !== origin.pointerId) return;
        if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) return finish(ev);

        if (!started) {
          const x = Math.abs(ev.clientX - origin.clientX);
          const y = Math.abs(ev.clientY - origin.clientY);
          // 竖向意图优先：让页面正常滚动
          if (y >= 7 && y >= x) return finish(ev);
          if (x < 7 || x <= y) return;
          if (!begin()) return finish(ev);
        }

        const point = { x: ev.clientX, y: ev.clientY, time: ev.timeStamp };
        samples.push(point);
        while (samples.length > 2 && point.time - samples[1].time >= 100) {
          samples.shift();
        }
        move?.(ev);
      },
      options,
    );

    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      view.addEventListener(
        type,
        (upEvent) => {
          const ev = upEvent as PointerEvent;
          if (ev.pointerId !== origin.pointerId) return;
          // 触摸可能在子元素上隐式捕获后转移，这里要忽略那次丢失
          if (type === 'lostpointercapture' && ev.composedPath()[0] !== handle) return;
          finish(ev, type === 'pointerup');
        },
        options,
      );
    }

    for (const type of ['contextmenu', 'blur', 'pagehide'] as const) {
      view.addEventListener(type, (ev) => finish(ev), {
        signal: listeners.signal,
        capture: type === 'contextmenu',
      });
    }

    doc.addEventListener('visibilitychange', (ev) => finish(ev), options);
  });
}
