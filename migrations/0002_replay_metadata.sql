-- Store the exact rule config and score context used to replay a completed round.
ALTER TABLE replays ADD COLUMN config_json TEXT;
ALTER TABLE replays ADD COLUMN scores_before_json TEXT;
ALTER TABLE replays ADD COLUMN scores_after_json TEXT;
