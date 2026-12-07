This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Sprint 5 Patient Management

Patient records now support optional email and emergency-contact fields, plus a
controlled `Active`/`Inactive` status. Existing records remain compatible; status
and optional fields default or remain absent rather than being fabricated.

Patient search supports the patient ID, name, phone, email, and status filters,
with server-side pagination and sorting. API reads are available to Admin,
Doctor, and Receptionist roles. Admin and Receptionist roles may create and
update patients/statuses; permanent deletion remains Admin-only.

Useful validation commands:

- `npm test` - runs focused Sprint 5 contracts and service guards
- `npm run lint` - runs the configured Next.js/TypeScript lint checks
- `npx tsc --noEmit` - checks TypeScript
- `npm run build` - creates the production build

### Sprint 5.1 Security Notes

Patient routes use operation-specific server-side role policies. Receptionists
may update only the allowlisted demographic/contact fields. Only administrators
may change status or permanently delete records. Doctors have read access but
cannot modify patient profiles. The update service repeats field authorization
so direct service calls cannot bypass the route policy.

Patient detail responses are explicit allowlist DTOs and do not include MongoDB
`_id` or unspecified clinical fields. The current patient model has no clinical
notes, diagnoses, treatments, or medical-history data. Doctor clinical access
therefore remains dependent on a separately scoped clinical-record design; this
prototype does not create or synthesize clinical records.

JWT verification accepts HS256 only and validates the expected user ID, email,
and role claims. Authentication remains stateless: logging out clears the
browser cookie but does not revoke a copied token before its eight-hour expiry.
Cookies are HttpOnly, Secure in production, and SameSite=Lax. There is no
explicit CSRF token or Origin validation, so cross-site request protections
should be reviewed before production deployment.
