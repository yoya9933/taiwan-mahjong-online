import type { AutoPlayOptions } from '../autoPlay';

const OPTIONS = [
  { key: 'drawDiscard', label: '自動摸切', help: '只打出本次摸入的牌；可胡或暗槓、加槓時暫停。' },
  { key: 'win', label: '自動胡牌', help: '有合法自摸或胡牌機會時直接宣告。' },
  { key: 'pass', label: '自動過水', help: '不吃、不碰、不明槓；保留胡牌機會。' },
] as const;

export function AutoPlayMenu({ options, onChange }: {
  options: AutoPlayOptions;
  onChange: (options: AutoPlayOptions) => void;
}) {
  const count = Object.values(options).filter(Boolean).length;
  return (
    <details className="auto-play-menu">
      <summary className="btn-audio" aria-label={`自動操作設定，已開啟 ${count} 項`}>
        自動{count > 0 ? ` ${count}` : ''}
      </summary>
      <div className="auto-play-panel">
        {OPTIONS.map(({ key, label, help }) => (
          <label key={key}>
            <input type="checkbox" checked={options[key]}
              onChange={event => onChange({ ...options, [key]: event.target.checked })} />
            <span><strong>{label}</strong><small>{help}</small></span>
          </label>
        ))}
      </div>
    </details>
  );
}
