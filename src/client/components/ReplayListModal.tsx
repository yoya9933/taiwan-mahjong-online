import { useState } from 'react';
import {
  buildReplayTimeline,
  deleteReplay,
  listReplays,
  parseReplayJson,
  saveReplay,
  summarizeReplayResult,
  type ReplayRecord,
} from '../replay/replayStore';
import { ModalShell } from './ModalShell';

interface ReplayListModalProps {
  onSelectReplay: (record: ReplayRecord) => void;
  onClose: () => void;
}

export function ReplayListModal({ onSelectReplay, onClose }: ReplayListModalProps) {
  const [replays, setReplays] = useState<ReplayRecord[]>(() => listReplays());
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReplayRecord | null>(null);

  const handleImport = () => {
    try {
      const rec = parseReplayJson(importText);
      buildReplayTimeline(rec);
      const next = saveReplay(rec);
      setReplays(next);
      setImportText('');
      setImportError(null);
      setImportOpen(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '匯入失敗');
    }
  };

  const handleConfirmDelete = () => {
    if (!deleteTarget) return;
    setReplays(deleteReplay(deleteTarget.id));
    setDeleteTarget(null);
  };

  return (
    <>
      <ModalShell
        labelledBy="replay-list-title"
        className="settlement-modal replay-list-modal"
        onClose={onClose}
      >
        <header className="settlement-header">
          <span className="badge">決定性牌譜重播系統</span>
          <h2 id="replay-list-title">歷史牌譜紀錄（近 30 局）</h2>
        </header>

        <div className="replay-list-toolbar">
          <button
            type="button"
            className="btn-secondary"
            aria-expanded={importOpen}
            onClick={() => setImportOpen((v) => !v)}
          >
            {importOpen ? '取消匯入' : '匯入牌譜 JSON'}
          </button>
        </div>

        {importOpen && (
          <div className="replay-import-box">
            <textarea
              rows={4}
              aria-label="牌譜 JSON 內容"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="貼上牌譜 JSON 內容..."
            />
            {importError && <div className="error-banner">{importError}</div>}
            <button type="button" className="btn-start" onClick={handleImport}>
              確認匯入
            </button>
          </div>
        )}

        {replays.length === 0 ? (
          <div className="replay-empty-state">
            目前還沒有已完成的對局牌譜。打完任一局後系統會自動儲存，隨時可回來覆盤！
          </div>
        ) : (
          <div className="replay-items-list">
            {replays.map((r) => (
              <div key={r.id} className="replay-item-row">
                <div className="replay-item-meta">
                  <strong>
                    {r.mode === 'online' ? `線上房 ${r.roomCode ?? ''}` : '單機對戰'} · 第{' '}
                    {r.roundNumber} 局
                  </strong>
                  <span className="replay-item-result">{summarizeReplayResult(r)}</span>
                  <small>
                    {new Date(r.createdAt).toLocaleString('zh-TW')} · 共 {r.actions.length} 手
                  </small>
                </div>
                <div className="replay-item-actions">
                  <button
                    type="button"
                    className="btn-sit"
                    onClick={() => onSelectReplay(r)}
                  >
                    播放回放
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setDeleteTarget(r)}
                  >
                    刪除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <footer className="settlement-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            關閉
          </button>
        </footer>
      </ModalShell>

      {deleteTarget && (
        <ModalShell
          labelledBy="replay-delete-title"
          className="settlement-modal confirm-modal"
          backdropClassName="modal-backdrop modal-backdrop-nested"
          onClose={() => setDeleteTarget(null)}
        >
          <header className="settlement-header confirm-modal-header">
            <span className="badge">刪除牌譜</span>
            <h2 id="replay-delete-title">確定要刪除這份牌譜嗎？</h2>
          </header>
          <p className="confirm-modal-message">
            {deleteTarget.mode === 'online'
              ? `線上房 ${deleteTarget.roomCode ?? ''}`
              : '單機對戰'}{' '}
            · 第 {deleteTarget.roundNumber} 局
            <br />
            刪除後將無法復原。
          </p>
          <footer className="settlement-footer confirm-modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setDeleteTarget(null)}
            >
              取消
            </button>
            <button type="button" className="btn-start btn-danger" onClick={handleConfirmDelete}>
              確認刪除
            </button>
          </footer>
        </ModalShell>
      )}
    </>
  );
}
