import mongoose, { type Query, type Schema } from "mongoose";
import { assertDemoWriterContextActive } from "@/lib/demoWriterContext";

function demoWriterGuardPlugin(schema: Schema): void {
  schema.pre(
    /^(find|count|distinct|update|delete|replace)/,
    function (this: Query<unknown, unknown>) {
      const context = assertDemoWriterContextActive();
      if (context) this.setOptions({ session: context.session });
    }
  );

  schema.pre("save", function () {
    const context = assertDemoWriterContextActive();
    if (context) this.$session(context.session);
  });

  schema.pre("insertMany", function (next, _documents, options) {
    const context = assertDemoWriterContextActive();
    if (context) {
      if (!options) throw new Error("Demo insertMany options are unavailable.");
      options.session = context.session;
    }
    next();
  });

  schema.pre("aggregate", function () {
    const context = assertDemoWriterContextActive();
    if (context) this.session(context.session);
  });
}

mongoose.plugin(demoWriterGuardPlugin);
