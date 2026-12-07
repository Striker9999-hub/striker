import { useId } from "react";
import { LIST_ORDER_LABELS, type ListOrder } from "@/utils/listOrder";

/** "Order: CSV order / Company name / Status"; CSV order is the default. */
export function ListOrderSelect({ value, onChange }: { value: ListOrder; onChange: (v: ListOrder) => void }) {
  const id = useId();
  return (
    <label htmlFor={id} className="inline">
      Order{" "}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as ListOrder)}>
        {(Object.keys(LIST_ORDER_LABELS) as ListOrder[]).map((k) => (
          <option key={k} value={k}>
            {LIST_ORDER_LABELS[k]}
          </option>
        ))}
      </select>
    </label>
  );
}
