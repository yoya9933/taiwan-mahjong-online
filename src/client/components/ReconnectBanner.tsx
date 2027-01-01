import { ModalShell } from './ModalShell';

interface ReconnectBannerProps {
  onReconnect: () => void;
  onLeave?: () => void;
}

export function ReconnectBanner({ onReconnect, onLeave }: ReconnectBannerProps) {
  return (
    <ModalShell
      labelledBy="reconnect-title"
      describedBy="reconnect-description"
      className="reconnect-modal"
      backdropClassName="modal-backdrop reconnect-backdrop"
      role="alertdialog"
      initialFocus="first-focusable"
      closeOnEscape={false}
    >
      <div className="reconnect-banner">
        <div className="reconnect-banner-copy">
          <strong id="reconnect-title">網路連線已中斷</strong>
          <p id="reconnect-description">
            已保留你的座位與重連憑證，請確認網路恢復後點擊「重新連線」繼續。
          </p>
        </div>
        <div className="reconnect-actions">
          <button type="button" className="btn-reconnect" onClick={onReconnect}>
            重新連線
          </button>
          {onLeave && (
            <button type="button" className="btn-secondary reconnect-leave-btn" onClick={onLeave}>
              離開房間
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
