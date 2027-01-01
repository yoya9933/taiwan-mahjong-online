interface ReconnectBannerProps {
  onReconnect: () => void;
}

export function ReconnectBanner({ onReconnect }: ReconnectBannerProps) {
  return (
    <div className="reconnect-banner" role="alert" aria-live="assertive">
      <div className="reconnect-banner-copy">
        <strong>網路連線已中斷</strong>
        <p>已保留你的座位與重連憑證，請確認網路恢復後點擊「重新連線」繼續。</p>
      </div>
      <button type="button" className="btn-reconnect" onClick={onReconnect}>
        重新連線
      </button>
    </div>
  );
}
