import { useEffect, useRef, useState } from 'react';
import { STAMPS, STAMP_COOLDOWN_MS, type StampId } from '../../shared/stamps';

const IDS = Object.keys(STAMPS) as StampId[];

export function StampMenu({ onSend }: { onSend: (stampId: StampId) => void }) {
  const menu = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const [cooling, setCooling] = useState(false);

  useEffect(() => {
    if (!cooling) return;
    const timer = window.setTimeout(() => setCooling(false), STAMP_COOLDOWN_MS);
    return () => window.clearTimeout(timer);
  }, [cooling]);

  return (
    <details className="stamp-menu" ref={menu}>
      <summary className="btn-audio" ref={summary} aria-label="牌桌快捷表情">表情</summary>
      <div className="stamp-picker">
        <div className="stamp-picker-title">牌桌表情</div>
        <p>{cooling ? '稍等一下，就能再送出表情。' : '選一個表情和朋友互動'}</p>
        <div className="stamp-grid">
          {IDS.map(id => (
            <button type="button" key={id} disabled={cooling} onClick={() => {
              if (cooling) return;
              onSend(id);
              setCooling(true);
              if (menu.current) menu.current.open = false;
              summary.current?.focus();
            }}>{STAMPS[id]}</button>
          ))}
        </div>
        <small>每 2.5 秒最多一則</small>
      </div>
    </details>
  );
}
