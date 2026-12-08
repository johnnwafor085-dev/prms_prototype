import assert from "node:assert/strict";
import test from "node:test";
import mongoose, { Types } from "mongoose";
import UserModel from "../models/User";
import PatientModel from "../models/Patient";
import ServiceChargeModel from "../models/ServiceCharge";
import InvoiceModel from "../models/Invoice";
import PaymentModel from "../models/Payment";
import { UserRole } from "../types";
import type { CurrentUser } from "../lib/currentUser";
import { generatePatientId } from "../utils/generatePatientId";

const TEST_URI = process.env.MONGODB_TEST_URI;
const DEVELOPMENT_URI = process.env.MONGODB_URI;

function databaseName(uri: string): string {
  const parsed = new URL(uri);
  const name = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  assert.ok(name, "MongoDB integration URI must specify a database name.");
  return name;
}

test(
  "Sprint 9 billing and reconciliation production services",
  { skip: TEST_URI ? false : "MONGODB_TEST_URI is not configured; MONGODB_URI fallback is disabled." },
  async () => {
    assert.ok(TEST_URI, "MONGODB_TEST_URI is required.");
    assert.ok(DEVELOPMENT_URI, "MONGODB_URI is required to verify test database separation.");
    assert.notEqual(TEST_URI, DEVELOPMENT_URI);
    assert.notEqual(databaseName(TEST_URI), databaseName(DEVELOPMENT_URI));

    process.env.MONGODB_URI = TEST_URI;
    const createdUsers: Types.ObjectId[] = [];
    const createdPatients: Types.ObjectId[] = [];
    const createdCharges: Types.ObjectId[] = [];
    const createdInvoices: Types.ObjectId[] = [];
    const createdPayments: Types.ObjectId[] = [];
    const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const { connectToDatabase } = await import("../lib/mongodb");
      const {
        createServiceCharge,
        createInvoice,
        issueInvoice,
        recordPayment,
        voidInvoice,
      } = await import("../services/billingService");
      const { getManagementReport } = await import("../services/reportingService");
      await connectToDatabase();

      const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
      assert.equal(hello?.isWritablePrimary, true);
      assert.equal(typeof hello?.setName, "string", "The test MongoDB target must support transactions.");
      const probe = await mongoose.startSession();
      try {
        await probe.withTransaction(async () => {
          await InvoiceModel.countDocuments({ invoiceId: "__sprint9_probe__" }).session(probe).exec();
        });
      } finally {
        await probe.endSession();
      }

      const billingUser = await UserModel.create({
        username: `s9-${suffix}-billing`,
        email: `s9-${suffix}-billing@synthetic.example`,
        password: "$2b$synthetic-not-a-real-password",
        role: UserRole.BILLING_CLERK,
        isActive: true,
      });
      createdUsers.push(billingUser._id as Types.ObjectId);
      const billingActor: CurrentUser = {
        userId: String(billingUser._id),
        username: billingUser.username,
        email: billingUser.email,
        role: UserRole.BILLING_CLERK,
      };

      const patient = await PatientModel.create({
        patientId: generatePatientId(),
        firstName: "Synthetic",
        lastName: `Invoice-${suffix}`,
        dateOfBirth: new Date("1990-01-01T00:00:00.000Z"),
        gender: "Other",
        phoneNumber: "0000000000",
        address: "Synthetic address",
        status: "Active",
      });
      createdPatients.push(patient._id as Types.ObjectId);

      const chargeResult = await createServiceCharge({
        code: `SYNTH-${suffix}`.slice(0, 40),
        name: "Synthetic service",
        amountMinor: 5000,
        currency: "NGN",
      }, billingActor);
      assert.equal(chargeResult.success, true);
      if (!chargeResult.success) throw new Error("Synthetic charge creation failed.");
      const charge = await ServiceChargeModel.findOne({ chargeId: chargeResult.value.chargeId }).lean().exec();
      assert.ok(charge);
      createdCharges.push(charge._id as Types.ObjectId);

      const invoiceResult = await createInvoice({
        patientId: patient.patientId,
        currency: "NGN",
        idempotencyKey: `s9-${suffix}-invoice`,
        items: [{ chargeId: chargeResult.value.chargeId, quantity: 2 }],
      }, billingActor);
      assert.equal(invoiceResult.success, true);
      if (!invoiceResult.success) throw new Error("Synthetic invoice creation failed.");
      const invoiceDoc = await InvoiceModel.findOne({ invoiceId: invoiceResult.value.invoiceId }).lean().exec();
      assert.ok(invoiceDoc);
      createdInvoices.push(invoiceDoc._id as Types.ObjectId);
      assert.equal(invoiceResult.value.totalMinor, 10000);
      assert.equal(invoiceResult.value.status, "Draft");

      const issued = await issueInvoice(invoiceResult.value.invoiceId, billingActor);
      assert.equal(issued.success, true);
      if (!issued.success) throw new Error("Synthetic invoice issuance failed.");
      assert.equal(issued.value.status, "Issued");

      const paymentResult = await recordPayment({
        amountMinor: 4000,
        currency: "NGN",
        method: "CASH",
        idempotencyKey: `s9-${suffix}-payment`,
        allocations: [{ invoiceId: invoiceResult.value.invoiceId, amountMinor: 4000 }],
      }, billingActor);
      assert.equal(paymentResult.success, true);
      if (!paymentResult.success) throw new Error("Synthetic payment recording failed.");
      const paymentDoc = await PaymentModel.findOne({ paymentId: paymentResult.value.paymentId }).lean().exec();
      assert.ok(paymentDoc);
      createdPayments.push(paymentDoc._id as Types.ObjectId);

      const partialInvoice = await InvoiceModel.findOne({ invoiceId: invoiceResult.value.invoiceId }).lean().exec();
      assert.ok(partialInvoice);
      assert.equal(partialInvoice.status, "Partially Paid");
      assert.equal(partialInvoice.paidMinor, 4000);
      assert.equal(partialInvoice.outstandingMinor, 6000);

      const voidPartial = await voidInvoice(invoiceResult.value.invoiceId, billingActor);
      assert.equal(voidPartial.success, false);
      if (!voidPartial.success) assert.equal(voidPartial.reason, "CONFLICT");

      const duplicate = await recordPayment({
        amountMinor: 100,
        currency: "NGN",
        method: "CASH",
        idempotencyKey: `s9-${suffix}-payment`,
        allocations: [{ invoiceId: invoiceResult.value.invoiceId, amountMinor: 100 }],
      }, billingActor);
      assert.equal(duplicate.success, false);
      if (!duplicate.success) assert.equal(duplicate.reason, "CONFLICT");

      const paidPayment = await recordPayment({
        amountMinor: 6000,
        currency: "NGN",
        method: "BANK_TRANSFER",
        idempotencyKey: `s9-${suffix}-payment-paid`,
        allocations: [{ invoiceId: invoiceResult.value.invoiceId, amountMinor: 6000 }],
      }, billingActor);
      assert.equal(paidPayment.success, true);
      if (paidPayment.success) {
        const paidDoc = await PaymentModel.findOne({ paymentId: paidPayment.value.paymentId }).lean().exec();
        assert.ok(paidDoc);
        createdPayments.push(paidDoc._id as Types.ObjectId);
      }

      const paidInvoice = await InvoiceModel.findOne({ invoiceId: invoiceResult.value.invoiceId }).lean().exec();
      assert.ok(paidInvoice);
      assert.equal(paidInvoice.status, "Paid");
      assert.equal(paidInvoice.paidMinor, 10000);
      assert.equal(paidInvoice.outstandingMinor, 0);

      const voidPaid = await voidInvoice(invoiceResult.value.invoiceId, billingActor);
      assert.equal(voidPaid.success, false);
      if (!voidPaid.success) assert.equal(voidPaid.reason, "CONFLICT");

      const report = await getManagementReport({}, billingActor);
      assert.equal(report.success, true);
      if (report.success) {
        assert.equal(report.value.reconciliation.reconciles, true);
      }
    } finally {
      if (createdPayments.length) await PaymentModel.deleteMany({ _id: { $in: createdPayments } }).exec();
      if (createdInvoices.length) await InvoiceModel.deleteMany({ _id: { $in: createdInvoices } }).exec();
      if (createdCharges.length) await ServiceChargeModel.deleteMany({ _id: { $in: createdCharges } }).exec();
      if (createdPatients.length) await PatientModel.deleteMany({ _id: { $in: createdPatients } }).exec();
      if (createdUsers.length) await UserModel.deleteMany({ _id: { $in: createdUsers } }).exec();
      await mongoose.disconnect();
    }
  }
);
