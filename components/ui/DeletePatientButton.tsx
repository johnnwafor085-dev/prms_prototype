/**
 * components/ui/DeletePatientButton.tsx
 *
 * Reusable patient-deletion trigger with accessible confirmation Modal.
 * Preserves DELETE /api/patients/[patientId] and navigation to
 * /dashboard/patients on success.
 */

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import Alert from "@/components/ui/Alert";

interface DeletePatientButtonProps {
  patientId: string;
  patientName?: string;
}

export default function DeletePatientButton({
  patientId,
  patientName,
}: DeletePatientButtonProps) {
  const router = useRouter();

  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  function handleOpenModal(): void {
    setError("");
    setIsModalOpen(true);
  }

  function handleCloseModal(): void {
    if (isDeleting) return;
    setError("");
    setIsModalOpen(false);
  }

  async function handleConfirmDelete(): Promise<void> {
    setError("");
    setIsDeleting(true);

    try {
      const response = await fetch(`/api/patients/${patientId}`, {
        method: "DELETE",
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message ?? "Unable to delete patient. Please try again.");
        return;
      }

      setIsModalOpen(false);
      router.push("/dashboard/patients");
      router.refresh();
    } catch {
      setError(
        "Unable to connect. Please check your connection and try again."
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <>
      <Button variant="danger" onClick={handleOpenModal}>
        Delete Patient
      </Button>

      <Modal
        isOpen={isModalOpen}
        onClose={handleCloseModal}
        title="Delete patient record?"
        description="This action permanently removes the patient record from the registry."
        maxWidth="md"
        footer={
          <>
            <Button
              variant="outline"
              onClick={handleCloseModal}
              disabled={isDeleting}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={isDeleting}
              onClick={handleConfirmDelete}
            >
              Confirm Delete
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error && <Alert variant="error">{error}</Alert>}

          <div className="rounded-lg border border-red-200 bg-red-50/70 p-4">
            <p className="text-sm text-red-900">
              You are about to permanently delete{" "}
              {patientName ? (
                <strong className="font-semibold">{patientName}</strong>
              ) : (
                "this patient record"
              )}{" "}
              (<span className="font-mono font-semibold">{patientId}</span>).
            </p>
            <p className="mt-1.5 text-xs text-red-700">
              This operation cannot be undone. Verify you have selected the
              correct patient identifier before proceeding.
            </p>
          </div>
        </div>
      </Modal>
    </>
  );
}
