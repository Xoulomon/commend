ALTER TABLE "deposits" DROP CONSTRAINT "deposits_network_operationId_unique";--> statement-breakpoint
CREATE INDEX "deposits_network_memo_index" ON "deposits" USING btree ("network","memo");--> statement-breakpoint
CREATE INDEX "deposits_matched_tip_id_index" ON "deposits" USING btree ("matched_tip_id");--> statement-breakpoint
ALTER TABLE "deposits" DROP COLUMN "from_address";--> statement-breakpoint
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_network_operationId_currency_unique" UNIQUE("network","operation_id","currency");