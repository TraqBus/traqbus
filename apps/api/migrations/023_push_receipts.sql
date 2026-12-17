-- Expo push receipts (#136). Expo answers a send with a ticket; whether Apple or Google took the
-- message comes later in a receipt, and an uninstalled app (DeviceNotRegistered) often shows only
-- there. receipt is 'ok', the error Expo gave, or 'unavailable' once Expo no longer keeps it.
ALTER TABLE notification_deliveries ADD COLUMN ticket_id text CHECK (char_length(ticket_id) <= 100);
ALTER TABLE notification_deliveries ADD COLUMN sent_at timestamptz;
ALTER TABLE notification_deliveries ADD COLUMN receipt text CHECK (char_length(receipt) <= 500);
-- When Expo was last asked and had no answer yet, so unanswered rows go to the back of the queue.
ALTER TABLE notification_deliveries ADD COLUMN receipt_asked_at timestamptz;
CREATE INDEX notification_deliveries_receipt_due ON notification_deliveries (receipt_asked_at NULLS FIRST, sent_at)
  WHERE ticket_id IS NOT NULL AND receipt IS NULL;
