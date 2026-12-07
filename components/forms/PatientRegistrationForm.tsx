/**
 * components/forms/PatientRegistrationForm.tsx
 *
 * Patient registration form component — UI orchestration layer.
 * Preserves client/server validation merging and POST /api/patients.
 */

"use client";

import { useState } from "react";
import Link from "next/link";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Button from "@/components/ui/Button";
import Alert from "@/components/ui/Alert";
import Badge from "@/components/ui/Badge";
import { Gender } from "@/types/patient";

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
}

type FormErrors = Partial<Record<keyof FormValues, string>>;

const INITIAL_VALUES: FormValues = {
  firstName: "",
  lastName: "",
  dateOfBirth: "",
  gender: "",
  phoneNumber: "",
  address: "",
  email: "",
  emergencyContactName: "",
  emergencyContactPhone: "",
  emergencyContactRelationship: "",
};

const GENDER_OPTIONS = [
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
  { value: "Other", label: "Other" },
];

function validateForm(values: FormValues): FormErrors {
  const errors: FormErrors = {};

  if (!values.firstName.trim()) errors.firstName = "First name is required.";
  if (!values.lastName.trim()) errors.lastName = "Last name is required.";
  if (!values.dateOfBirth) errors.dateOfBirth = "Date of birth is required.";
  if (!values.gender) errors.gender = "Gender is required.";
  if (!values.phoneNumber.trim()) errors.phoneNumber = "Phone number is required.";
  if (!values.address.trim()) errors.address = "Address is required.";

  return errors;
}

function hasErrors(errors: FormErrors): boolean {
  return Object.keys(errors).length > 0;
}

export default function PatientRegistrationForm() {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSubmitted, setIsSubmitted] = useState<boolean>(false);
  const [patientId, setPatientId] = useState<string>("");

  function handleChange(
    event: React.ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >
  ): void {
    const { name, value } = event.target;
    setValues((previous) => ({ ...previous, [name]: value }));
    setErrors((previous) => ({ ...previous, [name]: undefined }));
  }

  function handleResetForm(): void {
    setValues(INITIAL_VALUES);
    setErrors({});
    setFormError("");
    setPatientId("");
    setIsSubmitted(false);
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

    setIsLoading(true);

    try {
      const response = await fetch("/api/patients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const data = await response.json();

      if (!response.ok) {
        setFormError(data.message ?? "Registration failed. Please try again.");
        if (data.errors) {
          setErrors(data.errors as FormErrors);
        }
        return;
      }

      setPatientId(data.data.patient.patientId);
      setIsSubmitted(true);
    } catch {
      setFormError(
        "Unable to connect. Please check your connection and try again."
      );
    } finally {
      setIsLoading(false);
    }
  }

  if (isSubmitted) {
    return (
      <div
        role="status"
        className="animate-fade-in-up space-y-6 py-4 text-center sm:text-left"
      >
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700">
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M5 13l4 4L19 7"
              />
            </svg>
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Patient Registered Successfully
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              A new patient record has been created and assigned a unique
              identifier.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <span className="text-xs font-medium text-slate-500">
                Assigned Patient ID:
              </span>
              <Badge variant="success" dot>
                <span className="font-mono font-semibold">{patientId}</span>
              </Badge>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row">
          <Link
            href={`/dashboard/patients/${patientId}`}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-700 px-4 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            View Patient Record
          </Link>
          <Button type="button" variant="outline" onClick={handleResetForm}>
            Register Another Patient
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-8"
      aria-label="Patient registration form"
    >
      {formError && (
        <Alert variant="error" title="Registration could not be completed">
          {formError}
        </Alert>
      )}

      {/* Section 1: Personal Information */}
      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Personal Information
        </legend>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <Input
            label="First name"
            name="firstName"
            type="text"
            placeholder="Jane"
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
            placeholder="Doe"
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
            placeholder="Select gender"
            required
            options={GENDER_OPTIONS}
            value={values.gender}
            onChange={handleChange}
            error={errors.gender}
            disabled={isLoading}
          />
        </div>
      </fieldset>

      {/* Section 2: Contact & Address */}
      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Contact &amp; Residential Details
        </legend>

        <Input
          label="Phone number"
          name="phoneNumber"
          type="tel"
          placeholder="+234 801 234 5678"
          required
          value={values.phoneNumber}
          onChange={handleChange}
          error={errors.phoneNumber}
          disabled={isLoading}
          helperText="Include international country code where applicable."
        />

        <Textarea
          label="Residential address"
          name="address"
          rows={3}
          placeholder="14 Allen Avenue, Ikeja, Lagos"
          required
          value={values.address}
          onChange={handleChange}
          error={errors.address}
          disabled={isLoading}
        />
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="w-full border-b border-slate-200 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
          Additional Contact Information (Optional)
        </legend>
        <Input
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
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
      </fieldset>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-500">
          Fields marked with <span className="text-red-600">*</span> are required.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href="/dashboard/patients"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            Cancel
          </Link>
          <Button type="submit" isLoading={isLoading}>
            Register Patient
          </Button>
        </div>
      </div>
    </form>
  );
}
