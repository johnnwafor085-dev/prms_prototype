import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Schema, type Mongoose } from "mongoose";
import { NextResponse } from "next/server";
import {
  withDemoWriterPermit,
} from "../lib/demoWriterPermit";
import {
  DemoWriterPermitLostError,
  runInDemoWriterContext,
  type DemoWriterContext,
} from "../lib/demoWriterContext";
import "../models/demoWriterGuard";

test("demo writer model middleware binds writes to the fenced transaction", async () => {
  const schema = new Schema({}, { bufferCommands: false });
  const model = mongoose.model("DemoWriterFenceGuardTest", schema);
  const session = {
    inTransaction: () => true,
  } as unknown as DemoWriterContext["session"];
  const context: DemoWriterContext = {
    token: "fenced-test",
    session,
    invalidated: false,
  };

  await runInDemoWriterContext(context, async () => {
    const query = model.updateOne({}, { $set: { value: true } });
    await query.exec();
    assert.equal(query.getOptions().session, session);
  });

  context.invalidated = true;
  await runInDemoWriterContext(context, async () => {
    await assert.rejects(
      model.updateOne({}, { $set: { value: false } }).exec(),
      DemoWriterPermitLostError
    );
  });
});

test("demo database writes fail closed when DEMO_MODE is disabled", async () => {
  const previousDemoMode = process.env.DEMO_MODE;
  const previousMongoUri = process.env.MONGODB_URI;
  let handlerCalled = false;
  delete process.env.DEMO_MODE;
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/prms_demo";

  try {
    const handler = withDemoWriterPermit(async () => {
      handlerCalled = true;
      return NextResponse.json({ success: true });
    });
    const response = await handler();
    assert.equal(response.status, 503);
    assert.equal(handlerCalled, false);
  } finally {
    if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previousDemoMode;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});

test("demo mutation handlers fail closed when writer coordination is unavailable", async () => {
  const previousDemoMode = process.env.DEMO_MODE;
  const previousMongoUri = process.env.MONGODB_URI;
  const previousCache = global.mongooseCache;
  let handlerCalled = false;

  process.env.DEMO_MODE = "true";
  process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/prms_demo";
  global.mongooseCache = {
    conn: {
      connection: {
        name: "prms_demo",
        db: {
          collection() {
            return {
              findOneAndUpdate: async () => {
                throw new Error("synthetic coordination database failure");
              },
            };
          },
        },
      },
    } as unknown as Mongoose,
    promise: null,
  };

  try {
    const handler = withDemoWriterPermit(async () => {
      handlerCalled = true;
      return NextResponse.json({ success: true });
    });

    const response = await handler();
    assert.equal(response.status, 503);
    assert.equal(handlerCalled, false);
  } finally {
    global.mongooseCache = previousCache;
    if (previousDemoMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previousDemoMode;
    if (previousMongoUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = previousMongoUri;
  }
});
