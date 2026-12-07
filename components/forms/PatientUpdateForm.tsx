/**
 * components/forms/PatientUpdateForm.tsx
 *
 * Patient update form component — UI orchestration layer.
 * Preserves partial-update diff computation (buildChangedFields)
 * and PUT /api/patients/[patientId] contract.
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import { Gender, PatientStatus } from "@/types/patient";
import { PatientDetailResponse } from "@/types/patientDetail";
import { PatientUpdateInput } from "@/types/patientUpdate";

interface FormValues {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: Gender | "";
  phoneNumber: string;
  address: string;
  email: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  emergencyContactRelationship: string;
  status: PatientStatus;
}

type FormErrors = Partial<Record<keyof FormValues, string>>;

interface PatientUpdateFormProps {
  patient: PatientDetailResponse;
  onSuccess: (updated: PatientDetailResponse) => void;
}

function toFormValues(patient: PatientDetailResponse): FormValues {
  return {
    firstName: patient.firstName,
    lastName: patient.lastName,
    dateOfBirth: new Date(patient.dateOfBirth).toISOString().split("T")[0],
    gender: patient.gender,
    phoneNumber: patient.phoneNumber,
    address: patient.address,
    email: patient.email ?? "",
    emergencyContactName: patient.emergencyContactName ?? "",
    emergencyContactPhone: patient.emergencyContactPhone ?? "",
    emergencyContactRelationship: patient.emergencyContactRelationship ?? "",
    status: patient.status ?? "Active",
  };
}

const GENDER_OPTIONS = [
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
  { value: "Other", label: "Other" },
];
const STATUS_OPTIONS = [
  { value: "Active", label: "Active" },
  { value: "Inactive", label: "Inactive" },
];

function validateForm(values: FormValues): FormErrors {
  const errors: FormErrors = {};

  if (!values.firstName.trim()) errors.firstName = "First name is required.";
  if (!values.lastName.trim()) errors.lastName = "Last name is required.";
  if (!values.dateOfBirth) errors.dateOfBirth = "Date of birth is required.";
  if (!values.phoneNumber.trim()) errors.phoneNumber = "Phone number is required.";
  if (!values.address.trim()) errors.address = "Address is required.";

  return errors;
}

function hasErrors(errors: FormErrors): boolean {
  return Object.keys(errors).length > 0;
}

function buildChangedFields(
  original: FormValues,
  current: FormValues
): PatientUpdateInput {
  const changes: PatientUpdateInput = {};

  if (current.firstName !== original.firstName) changes.firstName = current.firstName;
  if (current.lastName !== original.lastName) changes.lastName = current.lastName;
  if (current.dateOfBirth !== original.dateOfBirth) changes.dateOfBirth = current.dateOfBirth;
  if (current.gender !== original.gender) changes.gender = current.gender as Gender;
  if (current.phoneNumber !== original.phoneNumber) changes.phoneNumber = current.phoneNumber;
  if (current.address !== original.address) changes.address = current.address;
  if (current.email !== original.email) changes.email = current.email;
  if (current.emergencyContactName !== original.emergencyContactName) changes.emergencyContactName = current.emergencyContactName;
  if (current.emergencyContactPhone !== original.emergencyContactPhone) changes.emergencyContactPhone = current.emergencyContactPhone;
  if (current.emergencyContactRelationship !== original.emergencyContactRelationship) changes.emergencyContactRelationship = current.emergencyContactRelationship;
  if (current.status !== original.status) changes.status = current.status;

  return changes;
}

export default function PatientUpdateForm({
  patient,
  onSuccess,
}: PatientUpdateFormProps) {
  const [originalValues] = useState<FormValues>(() => toFormValues(patient));
  const [values, setValues] = useState<FormValues>(originalValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);

  function handleChange(
    event: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >
  ): void {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ): Promise<void> {
    event.preventDefault();
    setFormError("");

    const validationErrors = validateForm(values);
    if (hasErrors(validationErrors)) {
      setErrors(validationErrors);
      return;
    }

    const changedFields = buildChangedFields(originalValues, values);

    if (Object.keys(changedFields).length === 0) {
      setFormError("No changes were made to this patient record.");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch(`/api/patients/${patient.patientId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changedFields),
      });

      const data = await response.json();

      if (!response.ok) {
        setFormError(data.message ?? "Update failed. Please try again.");
        if (data.errors) {
          setErrors(data.errors as FormErrors);
        }
        return;
      }

      onSuccess(data.data.patient);
    } catch {
      setFormError(
        "Unable to connect. Please check your connection and try again."
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-8"
      aria-label="Patient update form"
    >
      {formError && <Alert variant="warning">{formError}</Alert>}

      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Personal Information
        </legend>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Input
            label="First name"
            name="firstName"
            type="text"
            required
            value={values.firstName}
            onChange={handleChange}
            error={errors.firstName}
            disabled={isLoading}
          />
          <Input
            label="Last name"
            name="lastName"
            type="text"
            required
            value={values.lastName}
            onChange={handleChange}
            error={errors.lastName}
            disabled={isLoading}
          />
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Input
            label="Date of birth"
            name="dateOfBirth"
            type="date"
            required
            value={values.dateOfBirth}
            onChange={handleChange}
            error={errors.dateOfBirth}
            disabled={isLoading}
          />
          <Select
            label="Gender"
            name="gender"
            required
            options={GENDER_OPTIONS}
            value={values.gender}
            onChange={handleChange}
            error={errors.gender}
            disabled={isLoading}
          />
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Contact &amp; Residential Details
        </legend>

        <Input
          label="Phone number"
          name="phoneNumber"
          type="tel"
          required
          value={values.phoneNumber}
          onChange={handleChange}
          error={errors.phoneNumber}
          disabled={isLoading}
        />

        <Textarea
          label="Residential address"
          name="address"
          rows={3}
          required
          value={values.address}
          onChange={handleChange}
          error={errors.address}
          disabled={isLoading}
        />
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Additional Contact Information
        </legend>
        <Input
          label="Email address"
          name="email"
          type="email"
          value={values.email}
          onChange={handleChange}
          error={errors.email}
          disabled={isLoading}
        />
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Input
            label="Emergency contact name"
            name="emergencyContactName"
            value={values.emergencyContactName}
            onChange={handleChange}
            error={errors.emergencyContactName}
            disabled={isLoading}
          />
          <Input
            label="Emergency contact phone"
            name="emergencyContactPhone"
            type="tel"
            value={values.emergencyContactPhone}
            onChange={handleChange}
            error={errors.emergencyContactPhone}
            disabled={isLoading}
          />
        </div>
        <Input
          label="Emergency contact relationship"
          name="emergencyContactRelationship"
          value={values.emergencyContactRelationship}
          onChange={handleChange}
          error={errors.emergencyContactRelationship}
          disabled={isLoading}
        />
        <Select
          label="Patient status"
          name="status"
          options={STATUS_OPTIONS}
          value={values.status}
          onChange={handleChange}
          error={errors.status}
          disabled={isLoading}
        />
      </fieldset>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          Only modified fields are transmitted on save.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href={`/dashboard/patients/${patient.patientId}`}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Cancel
          </Link>
          <Button type="submit" isLoading={isLoading}>
            Save Changes
          </Button>
        </div>
      </div>
    </form>
  );
}
