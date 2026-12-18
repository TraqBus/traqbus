-- A guardian can turn bus-near alerts off (ADR 0017): lead_minutes 0. NULL still means the default.
ALTER TABLE guardian_alert_preferences DROP CONSTRAINT guardian_alert_preferences_lead_minutes_check;
ALTER TABLE guardian_alert_preferences ADD CONSTRAINT guardian_alert_preferences_lead_minutes_check
  CHECK (lead_minutes IN (0, 5, 10, 15, 20, 30));
