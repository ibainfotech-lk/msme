-- F.17.6c: private-development reviewed-source drafts only.
-- NEVER POST these records to cash_transactions, invoices, bank settlement,
-- tax or production P&L. No real scanned source is inserted by migration.
CREATE TABLE `daily_book_review_drafts` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `created_by_user_id` CHAR(36) NOT NULL,
  `idempotency_key` VARCHAR(100) NOT NULL,
  `request_sha256` CHAR(64) NOT NULL,
  `source_label` VARCHAR(100) NOT NULL,
  `opening_cash_lkr` DECIMAL(12,2) NULL,
  `opening_bank_lkr` DECIMAL(12,2) NULL,
  `entries_json` JSON NOT NULL,
  `review_notes` VARCHAR(2000) NOT NULL DEFAULT '',
  `status` ENUM('DRAFT') NOT NULL DEFAULT 'DRAFT',
  `version` INT UNSIGNED NOT NULL DEFAULT 1,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_daily_review_business_id` (`business_id`,`id`),
  UNIQUE KEY `uq_daily_review_business_key` (`business_id`,`idempotency_key`),
  KEY `idx_daily_review_business_updated` (`business_id`,`updated_at`,`id`),
  CONSTRAINT `fk_daily_review_business`
    FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_daily_review_creator`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `chk_daily_review_version` CHECK (`version` >= 1),
  CONSTRAINT `chk_daily_review_openings`
    CHECK ((`opening_cash_lkr` IS NULL OR `opening_cash_lkr` >= 0.00)
       AND (`opening_bank_lkr` IS NULL OR `opening_bank_lkr` >= 0.00))
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- Immutable audit snapshots: updates require reason + optimistic version.
CREATE TABLE `daily_book_review_audits` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `draft_id` CHAR(36) NOT NULL,
  `edited_by_user_id` CHAR(36) NOT NULL,
  `prior_version` INT UNSIGNED NOT NULL,
  `new_version` INT UNSIGNED NOT NULL,
  `prior_entries_json` JSON NOT NULL,
  `next_entries_json` JSON NOT NULL,
  `reason` VARCHAR(500) NOT NULL,
  `edited_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_daily_review_audit_revision` (`draft_id`,`new_version`),
  KEY `idx_daily_review_audit_tenant` (`business_id`,`draft_id`,`new_version`),
  CONSTRAINT `fk_daily_review_audit_tenant`
    FOREIGN KEY (`business_id`,`draft_id`)
    REFERENCES `daily_book_review_drafts`(`business_id`,`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_daily_review_audit_editor`
    FOREIGN KEY (`edited_by_user_id`) REFERENCES `users`(`id`)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `chk_daily_review_audit_revision`
    CHECK (`new_version` = `prior_version` + 1)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
