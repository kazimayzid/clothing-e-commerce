CREATE UNIQUE INDEX "customer_addresses_one_default_per_user_key"
    ON "customer_addresses"("user_id")
    WHERE "is_default" = true;
