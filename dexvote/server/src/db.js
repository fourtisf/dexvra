"use strict";
const mongoose = require("mongoose");

mongoose.set("strictQuery", true);

async function connect(uri) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
    // Close idle sockets before a NAT / Atlas reaper does (Fourtis gotcha #13).
    maxIdleTimeMS: 60000,
    maxPoolSize: 20,
  });
  return mongoose.connection;
}

module.exports = { connect, mongoose };
