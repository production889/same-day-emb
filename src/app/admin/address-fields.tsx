import { Input } from "@/components/ui/input";
import { US_STATES, type Address } from "@/domain/address";

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";

/** Billing address inputs, shared by the invoice draft and the customer page. Names start with "address". */
export function AddressFields({ address }: { address: Address }) {
  return (
    <div className="grid gap-3 sm:grid-cols-6">
      <label className={`${labelClass} sm:col-span-4`}>
        Billing address
        <Input name="addressLine1" maxLength={120} defaultValue={address.line1 ?? ""} autoComplete="off" placeholder="Street address" className={fieldClass} />
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        Suite, unit (optional)
        <Input name="addressLine2" maxLength={120} defaultValue={address.line2 ?? ""} autoComplete="off" className={fieldClass} />
      </label>
      <label className={`${labelClass} sm:col-span-3`}>
        City
        <Input name="addressCity" maxLength={80} defaultValue={address.city ?? ""} autoComplete="off" className={fieldClass} />
      </label>
      <label className={`${labelClass} sm:col-span-1`}>
        State
        <select id="field-addressState" name="addressState" defaultValue={address.state ?? ""} className="h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-2 text-base text-foreground">
          <option value="">–</option>
          {Object.keys(US_STATES).map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        ZIP
        <Input id="field-addressZip" name="addressZip" inputMode="numeric" maxLength={10} defaultValue={address.postalCode ?? ""} autoComplete="off" className={fieldClass} />
      </label>
    </div>
  );
}

/** Reads the fields above from a submitted form. */
export const addressFromForm = (formData: FormData) => ({
  line1: formData.get("addressLine1"),
  line2: formData.get("addressLine2"),
  city: formData.get("addressCity"),
  state: formData.get("addressState"),
  postalCode: formData.get("addressZip"),
});
