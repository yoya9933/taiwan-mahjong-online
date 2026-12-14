import type { C2SMessage } from '../src/shared/protocol';
import { TOTAL_TILE_COUNT } from '../src/engine/tiles';
import { isStampId } from '../src/shared/stamps';
import { isMatchFormat } from '../src/engine/match';

export const MAX_MESSAGE_BYTES = 4096;
type RecordValue = Record<string, unknown>;

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function onlyKeys(value: RecordValue, ...keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isInteger(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function isString(value: unknown, max: number): boolean {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

function isCharacter(value: unknown): boolean {
  return typeof value === 'string' &&
    ['lin-qinghe', 'chen-yuxuan', 'su-yuqing', 'zhou-mingyuan'].includes(value);
}

function validAction(action: unknown): boolean {
  if (!isRecord(action) || !isInteger(action.seat, 0, 3)) return false;
  const validTile = (value: unknown) => isInteger(value, 0, TOTAL_TILE_COUNT - 1);
  switch (action.type) {
    case 'discard':
    case 'declare_ready':
    case 'kong_added':
      return onlyKeys(action, 'type', 'seat', 'tile') && validTile(action.tile);
    case 'chow':
    case 'pung':
    case 'kong_exposed':
    case 'kong_concealed': {
      const length = action.type === 'kong_concealed' ? 4 : action.type === 'kong_exposed' ? 3 : 2;
      return onlyKeys(action, 'type', 'seat', 'tiles') &&
        Array.isArray(action.tiles) && action.tiles.length === length &&
        action.tiles.every(validTile) && new Set(action.tiles).size === length;
    }
    case 'pass':
    case 'win_self':
    case 'win_discard':
      return onlyKeys(action, 'type', 'seat');
    default:
      return false;
  }
}

// Runtime validation at the network trust boundary, before any state mutation.
export function parseClientMessage(raw: string): C2SMessage | null {
  if (raw.length > MAX_MESSAGE_BYTES || new TextEncoder().encode(raw).byteLength > MAX_MESSAGE_BYTES) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  let valid = false;
  switch (value.t) {
    case 'join':
      valid = onlyKeys(value, 't', 'name', 'characterId', 'token', 'spectate') &&
        (value.spectate === undefined || typeof value.spectate === 'boolean') &&
        typeof value.name === 'string' && value.name.length <= 64 && isCharacter(value.characterId) &&
        (value.token === undefined || isString(value.token, 128));
      break;
    case 'sit':
      valid = onlyKeys(value, 't', 'seat') && isInteger(value.seat, 0, 3);
      break;
    case 'update_character':
      valid = onlyKeys(value, 't', 'characterId') && isCharacter(value.characterId);
      break;
    case 'update_config':
      valid = onlyKeys(value, 't', 'rulePreset', 'botDifficulty', 'matchFormat') &&
        (value.matchFormat === undefined || isMatchFormat(value.matchFormat)) &&
        (value.rulePreset === 'standard' || value.rulePreset === 'casual' || value.rulePreset === 'competitive') &&
        (value.botDifficulty === 'easy' || value.botDifficulty === 'normal' || value.botDifficulty === 'hard');
      break;
    case 'ready':
      valid = onlyKeys(value, 't', 'ready') && typeof value.ready === 'boolean';
      break;
    case 'stamp':
      valid = onlyKeys(value, 't', 'stampId') && isStampId(value.stampId);
      break;
    case 'start_match':
    case 'next_round':
    case 'ping':
      valid = onlyKeys(value, 't');
      break;
    case 'action':
      valid = onlyKeys(value, 't', 'seq', 'action') &&
        isInteger(value.seq, 0, Number.MAX_SAFE_INTEGER) && validAction(value.action);
      break;
  }
  return valid ? value as C2SMessage : null;
}
