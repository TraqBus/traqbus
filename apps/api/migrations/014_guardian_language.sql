-- A guardian's language for pushes and the apps (#117). NULL means never chosen: the app asks
-- once, and pushes go out in English until then. Stored per school membership, next to the
-- alert lead time; a row may now carry only one of the two choices.
ALTER TABLE guardian_alert_preferences ALTER COLUMN lead_minutes DROP NOT NULL;
ALTER TABLE guardian_alert_preferences ADD COLUMN language text CHECK (language IN ('en', 'hi'));
