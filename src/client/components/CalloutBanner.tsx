import type { CharacterProfile } from '../characters';
import type { CalloutInfo } from '../useSinglePlayerGame';

interface CalloutBannerProps {
  callout: CalloutInfo | null;
  characters: [CharacterProfile, CharacterProfile, CharacterProfile, CharacterProfile];
}

export function CalloutBanner({ callout, characters }: CalloutBannerProps) {
  if (!callout) return null;
  const char = characters[callout.seat];

  return (
    <div
      key={callout.timestamp}
      className={`callout-overlay ${callout.isWin ? 'is-win' : ''}`}
    >
      <div
        className="callout-slash"
        style={{
          borderColor: char.secondaryColor,
        }}
      >
        <div className="callout-speedlines" aria-hidden="true" />
        <div
          className="callout-portrait"
          style={{
            borderColor: char.secondaryColor,
            background: `linear-gradient(145deg, ${char.accentColor}, #0b1822)`,
          }}
        >
          {char.portraitUrl ? (
            <img src={char.portraitUrl} alt={char.name} />
          ) : (
            <span>{char.monogram}</span>
          )}
        </div>
        <div className="callout-copy">
          <div className="callout-label">{callout.label}</div>
          <div className="callout-speaker">
            <strong>{char.name}</strong>
            <span>「{callout.quote}」</span>
          </div>
        </div>
      </div>
    </div>
  );
}
