-- F.17.6f: additive invoice-collection allocations.
-- Invoice issuance itself remains cash-neutral. Collections write one
-- EXISTING cash_transactions receipt and one allocation in one transaction.
-- No sample invoices or customer ledger rows are imported.
CREATE TABLE `sales_invoice_cash_allocations` (
  `id` CHAR(36) NOT NULL,
  `business_id` CHAR(36) NOT NULL,
  `invoice_id` CHAR(36) NOT NULL,
  `cash_transaction_id` CHAR(36) NOT NULL,
  `amount_lkr` DECIMAL(12,2) NOT NULL,
  `created_by_user_id` CHAR(36) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_invoice_cash_transaction` (`cash_transaction_id`),
  UNIQUE KEY `uq_invoice_cash_business_entry` (`business_id`,`cash_transaction_id`),
  KEY `idx_invoice_cash_business_invoice` (`business_id`,`invoice_id`),
  KEY `idx_invoice_cash_created_by` (`created_by_user_id`),
  CONSTRAINT `fk_invoice_cash_allocation_business`
    FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`)
      ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_invoice_cash_allocation_invoice`
    FOREIGN KEY (`business_id`,`invoice_id`) REFERENCES `sales_invoices`(`business_id`,`id`)
      ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_invoice_cash_allocation_entry`
    FOREIGN KEY (`business_id`,`cash_transaction_id`) REFERENCES `cash_transactions`(`business_id`,`id`)
      ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `fk_invoice_cash_allocation_creator`
    FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`)
      ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `chk_invoice_cash_positive` CHECK (`amount_lkr`>0)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
