-- Atomic single-use redemption support for auth tokens.
--
-- A redemption attempt gets a unique redemption_id. The token compare-and-swap
-- and every account/session change in the same D1 batch are conditioned on
-- that marker. If another request wins the race, the losing batch changes no
-- account rows and the post-batch marker check reports the token as used.
-- Existing rows remain valid with NULL redemption_id values.

ALTER TABLE password_resets ADD COLUMN redemption_id TEXT;
ALTER TABLE email_verifications ADD COLUMN redemption_id TEXT;

CREATE INDEX idx_password_resets_redemption ON password_resets (redemption_id);
CREATE INDEX idx_email_verifications_redemption ON email_verifications (redemption_id);
