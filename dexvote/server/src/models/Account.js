"use strict";
const mongoose = require("mongoose");

/**
 * A website account: an email (kept only as the HMAC id, see services/emailLogin.js)
 * and a password (scrypt hash). The voter is `_id`, the same id an email session carries.
 */
const accountSchema = new mongoose.Schema(
  {
    _id: { type: String },
    name: { type: String, default: "" }, // the masked address, for the header
    passHash: { type: String, required: true },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Account || mongoose.model("Account", accountSchema);
