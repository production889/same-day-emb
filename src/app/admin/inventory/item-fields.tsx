import { Input } from "@/components/ui/input";
import { CONDITIONS, CONDITION_LABELS, LIMITS, NO_SIZE, ONE_SIZE, SIZE_NOT_APPLICABLE, SUGGESTED_CATEGORIES, type InventoryFields } from "@/domain/inventory";

export const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
export const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
export const selectClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-2 text-base text-foreground";

export const PROBLEMS: Record<string, string> = {
  category: "Add a category, like Shirt or Polo.",
  color: "Add the color.",
  size: "Add the size as written. Use One size for totes and aprons, or N/A or No size if the sheet says so.",
  qty: "The count must be a whole number, 0 or more.",
  condition: "Pick the condition.",
  removed: "That item was removed. Put it back first to change it.",
};

const SIZES = [
  "XS",
  "S",
  "M",
  "L",
  "XL",
  "2XL",
  "3XL",
  "4XL",
  "5XL",
  "Youth XS",
  "Youth S",
  "Youth M",
  "Youth L",
  "Youth XL",
  "Women's S",
  "Women's M",
  "Women's L",
  "Women's XL",
  "6M",
  "12M",
  "18M",
  ONE_SIZE,
  SIZE_NOT_APPLICABLE,
  NO_SIZE,
];

/** The count sheet's columns as form fields, shared by the add form and an item's page. */
export function ItemFields({
  item,
  choices,
  idPrefix,
}: {
  item: Partial<InventoryFields> | null;
  choices: { categories: string[]; brands: string[]; locations: string[] };
  idPrefix: string;
}) {
  const categories = [...new Set([...SUGGESTED_CATEGORIES, ...choices.categories])];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={labelClass}>
          Category
          <Input
            name="category"
            required
            maxLength={LIMITS.category}
            list={`${idPrefix}-categories`}
            defaultValue={item?.category ?? ""}
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          Item / product (style # if it has one)
          <Input
            name="style"
            maxLength={LIMITS.style}
            defaultValue={item?.style ?? ""}
            placeholder="ST350, or heavy blend"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          Brand (blank if no tag)
          <Input name="brand" maxLength={LIMITS.brand} list={`${idPrefix}-brands`} defaultValue={item?.brand ?? ""} autoComplete="off" className={fieldClass} />
        </label>
        <label className={labelClass}>
          Color
          <Input name="color" required maxLength={LIMITS.color} defaultValue={item?.color ?? ""} autoComplete="off" className={fieldClass} />
        </label>
        <label className={labelClass}>
          Size
          <Input
            name="size"
            required
            maxLength={LIMITS.size}
            list={`${idPrefix}-sizes`}
            defaultValue={item?.size ?? ""}
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className={labelClass}>
          Qty
          <Input name="qty" required type="number" min={0} max={100000} step={1} inputMode="numeric" defaultValue={item?.qty ?? ""} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Condition
          <select name="condition" defaultValue={item?.condition ?? "new"} className={selectClass}>
            {CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {CONDITION_LABELS[condition]}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Location / box
          <Input
            name="location"
            maxLength={LIMITS.location}
            list={`${idPrefix}-locations`}
            defaultValue={item?.location ?? ""}
            placeholder="Box 21"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Use for (optional)
          <Input name="useFor" maxLength={LIMITS.useFor} defaultValue={item?.useFor ?? ""} autoComplete="off" className={fieldClass} />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Notes (optional)
          <Input
            name="notes"
            maxLength={LIMITS.notes}
            defaultValue={item?.notes ?? ""}
            placeholder="Stain on collar, zip up, cropped…"
            autoComplete="off"
            className={fieldClass}
          />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" name="flagged" defaultChecked={item?.flagged ?? false} className="size-5 shrink-0 accent-lime" />
        Needs review: damaged, customer-owned, or unsure what it is
      </label>
      <datalist id={`${idPrefix}-categories`}>
        {categories.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id={`${idPrefix}-brands`}>
        {choices.brands.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id={`${idPrefix}-locations`}>
        {choices.locations.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id={`${idPrefix}-sizes`}>
        {SIZES.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
    </>
  );
}
