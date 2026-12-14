import type { FieldDef } from "../lib/domain/fields";

export interface RefOption {
  id: string;
  name: string;
}

export interface FieldInputProps {
  field: FieldDef;
  value: string | null;
  inherited?: { value: string | null; label: string | null } | null;
  onChange: (v: string | null) => void;
  disabledReason?: string | null;
  error?: string | null;
  refOptions?: RefOption[];
  variantOptions?: RefOption[];
}

function listToText(v: string | null): string {
  if (!v) return "";
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.join("\n") : v;
  } catch {
    return v;
  }
}

function textToList(t: string): string | null {
  const items = t.split("\n").map((s) => s.trim()).filter(Boolean);
  return items.length ? JSON.stringify(items) : null;
}

/** Renders one registry field with its help, inheritance, permission and provisioning state. */
export function FieldInput({ field, value, inherited, onChange, disabledReason, error, refOptions, variantOptions }: FieldInputProps) {
  const disabled = !!disabledReason || field.readOnly;
  const details = [field.help, disabledReason, field.consumers.length ? `Feeds: ${field.consumers.join(", ")}` : null].filter(Boolean).join(" · ");
  const common = { label: field.label, details, error: error ?? undefined, disabled: disabled || undefined };
  const str = value ?? "";
  const inheritNote =
    !value && inherited?.value ? (
      <div className="studio-inherited">Inherited from family: {inherited.label ?? inherited.value}. Enter a value to override.</div>
    ) : value && inherited?.value ? (
      <div className="studio-inherited">Overrides the family default ({inherited.label ?? inherited.value}).</div>
    ) : null;

  let control: React.ReactNode;
  if (field.type === "boolean") {
    // Empty is "not assessed", which is different from "No".
    control = (
      <s-select {...common} value={str} onChange={(e) => onChange(e.currentTarget.value || null)}>
        <s-option value="">Not assessed</s-option>
        <s-option value="true">Yes</s-option>
        <s-option value="false">No</s-option>
      </s-select>
    );
  } else if (field.choices) {
    control = (
      <s-select {...common} value={str} onChange={(e) => onChange(e.currentTarget.value || null)}>
        <s-option value="">None</s-option>
        {field.choices.map((c) => (
          <s-option key={c} value={c}>
            {c}
          </s-option>
        ))}
      </s-select>
    );
  } else if (field.type === "metaobject_reference" && refOptions) {
    control = (
      <s-select {...common} value={str} onChange={(e) => onChange(e.currentTarget.value || null)}>
        <s-option value="">{inherited?.value ? "Use family default" : "None"}</s-option>
        {refOptions.map((o) => (
          <s-option key={o.id} value={o.id}>
            {o.name}
          </s-option>
        ))}
      </s-select>
    );
  } else if (field.type === "variant_reference" && variantOptions) {
    control = (
      <s-select {...common} value={str} onChange={(e) => onChange(e.currentTarget.value || null)}>
        <s-option value="">First available in display order</s-option>
        {variantOptions.map((o) => (
          <s-option key={o.id} value={o.id}>
            {o.name}
          </s-option>
        ))}
      </s-select>
    );
  } else if (field.type === "multi_line_text_field" || field.type === "rich_text") {
    control = <s-text-area {...common} rows={field.type === "rich_text" ? 6 : 3} value={str} onInput={(e) => onChange(e.currentTarget.value || null)} />;
  } else if (field.type.startsWith("list.")) {
    control = (
      <s-text-area
        {...common}
        details={`${details} · One per line, in order.`}
        rows={4}
        value={listToText(value)}
        onInput={(e) => onChange(textToList(e.currentTarget.value))}
      />
    );
  } else if (field.type === "number_integer") {
    control = <s-number-field {...common} min={field.min} step={1} value={str} onInput={(e) => onChange(e.currentTarget.value || null)} />;
  } else if (field.type === "date") {
    control = <s-date-field {...common} value={str} onInput={(e) => onChange(e.currentTarget.value || null)} />;
  } else if (field.type === "color") {
    control = <s-color-field {...common} value={str} onInput={(e) => onChange(e.currentTarget.value || null)} />;
  } else if (field.type === "dimension") {
    // Stored as Shopify dimension JSON: {"value": 3.5, "unit": "cm"}
    let parsed: { value?: number; unit?: string } = {};
    try {
      parsed = value ? JSON.parse(value) : {};
    } catch {
      /* ignore */
    }
    control = (
      <s-stack direction="inline" gap="small-200" alignItems="end">
        <s-number-field
          {...common}
          value={parsed.value === undefined ? "" : String(parsed.value)}
          onInput={(e) => {
            const v = e.currentTarget.value;
            onChange(v ? JSON.stringify({ value: Number(v), unit: parsed.unit ?? "cm" }) : null);
          }}
        />
        <s-select
          label={`${field.label} unit`}
          labelAccessibilityVisibility="exclusive"
          value={parsed.unit ?? "cm"}
          disabled={disabled || undefined}
          onChange={(e) => parsed.value !== undefined && onChange(JSON.stringify({ value: parsed.value, unit: e.currentTarget.value }))}
        >
          <s-option value="mm">mm</s-option>
          <s-option value="cm">cm</s-option>
          <s-option value="in">in</s-option>
        </s-select>
      </s-stack>
    );
  } else if (field.type === "file_reference" || field.type === "list.file_reference") {
    control = <s-text-field {...common} disabled value={str} details={`${details} · Managed from the Media tab.`} />;
  } else {
    control = <s-text-field {...common} value={str} onInput={(e) => onChange(e.currentTarget.value || null)} />;
  }
  return (
    <div>
      {control}
      {inheritNote}
    </div>
  );
}
