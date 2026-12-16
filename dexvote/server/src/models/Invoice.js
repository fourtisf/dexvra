"use strict";
/**
 * A Buy Votes order. One temporary wallet per invoice; its private key is
 * stored ENCRYPTED (AES-256-GCM, WALLET_ENC_KEY). `status` moves
 * pending → paid → credited exactly once (atomic claims), and the funds
 * are swept to the treasury separately (sweptAt / sweepError).
 */
const mongoose = require("mongoose");

const invoiceSchema = new mongoose.Schema(
  {
    tokenId: { type: mongoose.Schema.Types.ObjectId, required: true },
    tokenKey: { type: String, required: true },
    symbol: { type: String, default: "" },
    groupId: { type: String, required: true },
    buyerId: { type: String, required: true, index: true },
    buyerUsername: { type: String, default: "" },
    buyerFirstName: { type: String, default: "" },
    packageSize: { type: Number, required: true },
    chain: { type: String, required: true },
    amount: { type: Number, required: true }, // native coin, display units
    amountBase: { type: String, required: true }, // wei / lamports, as a string
    address: { type: String, required: true, unique: true },
    encKey: { type: String, required: true },
    status: { type: String, enum: ["pending", "paid", "credited", "expired"], default: "pending", index: true },
    receivedBase: { type: String, default: "0" },
    paidAt: { type: Date, default: null },
    creditedAt: { type: Date, default: null },
    sweptAt: { type: Date, default: null },
    sweepTx: { type: String, default: "" },
    sweepError: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
    free: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Invoice || mongoose.model("Invoice", invoiceSchema);
