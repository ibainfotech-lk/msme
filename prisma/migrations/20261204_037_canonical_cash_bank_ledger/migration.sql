-- F.17.6c: additive canonical cash/bank ledger foundation, disposable CI only.
-- IMPORTANT: Existing INCOME/EXPENSE rows retain CASH and LEGACY_UNREVIEWED.
-- Do NOT reinterpret them as validated operating profit. No auto-import and
-- no production deployment is authorized by this migration.
ALTER TABLE `cash_transactions`
  ADD COLUMN `book_account` ENUM('CASH','BANK') NOT NULL DEFAULT 'CASH' AFTER `transaction_type`,
  ADD COLUMN `entry_kind` ENUM('LEGACY_UNREVIEWED','UNREVIEWED','OPERATING_CANDIDATE','NON_PNL_PROVISIONAL','TRANSFER_IN','TRANSFER_OUT')
      NOT NULL DEFAULT 'LEGACY_UNREVIEWED' AFTER `book_account`,
  ADD COLUMN `voucher_reference` VARCHAR(40) NULL AFTER `entry_kind`,
  ADD COLUMN `transfer_group_id` CHAR(36) NULL AFTER `voucher_reference`,
  ADD COLUMN `classification_reviewed` BOOLEAN NOT NULL DEFAULT FALSE AFTER `transfer_group_id`,
  ADD UNIQUE KEY `uq_daybook_business_voucher` (`business_id`,`voucher_reference`),
  ADD KEY `idx_daybook_business_date_account` (`business_id`,`occurred_on`,`book_account`),
  ADD KEY `idx_daybook_business_transfer` (`business_id`,`transfer_group_id`),
  ADD CONSTRAINT `chk_daybook_transfer_direction` CHECK (
    (`entry_kind`='TRANSFER_IN' AND `transaction_type`='INCOME' AND `transfer_group_id` IS NOT NULL)
    OR (`entry_kind`='TRANSFER_OUT' AND `transaction_type`='EXPENSE' AND `transfer_group_id` IS NOT NULL)
    OR (`entry_kind` NOT IN ('TRANSFER_IN','TRANSFER_OUT') AND `transfer_group_id` IS NULL)
  ),
  ADD CONSTRAINT `chk_daybook_classification` CHECK (
    `classification_reviewed`=0 OR `entry_kind` IN ('OPERATING_CANDIDATE','NON_PNL_PROVISIONAL')
  );

-- Opening balances are explicit, date-stamped, and immutable in F.17.6c.
-- No automatic creation from previous ledger lines or sample data.
CREATE TABLE `cash_book_openings` (
  `business_id` CHAR(36) NOT NULL,
  `account` ENUM('CASH','BANK') NOT NULL,
  `opening_on` DATE NOT NULL,
  `amount_lkr` DECIMAL(12,2) NOT NULL,
  `created_by_user_id` CHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`business_id`,`account`),
  KEY `idx_daybook_opening_actor` (`created_by_user_id`),
  CONSTRAINT `fk_daybook_opening_business`
    FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_daybook_opening_creator`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `chk_daybook_opening_amount` CHECK (`amount_lkr`>=0.00)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
