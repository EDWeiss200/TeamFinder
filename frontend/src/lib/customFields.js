/**
 * Нормализация custom_fields_schema из разных форматов бэкенда/документации:
 * массив полей, { fields: [...] }, { fields: { id: {...} } } или map { id: {...} }.
 */
function normalizeOptions(rawOptions) {
  if (!Array.isArray(rawOptions)) return []
  return rawOptions
    .map((option) => {
      if (option === null || option === undefined) return null
      if (typeof option === 'object') {
        const value = option.value ?? option.id ?? option.key ?? option.label
        if (value === null || value === undefined) return null
        return { value: String(value), label: String(option.label ?? option.title ?? value) }
      }
      return { value: String(option), label: String(option) }
    })
    .filter(Boolean)
}

function normalizeField(raw, fallbackId) {
  if (!raw) return null
  if (typeof raw !== 'object') return null

  const id = String(raw.id ?? raw.name ?? raw.key ?? fallbackId ?? '').trim()
  if (!id) return null

  const type = String(raw.type ?? raw.field_type ?? 'text').toLowerCase()
  const options = normalizeOptions(raw.options ?? raw.choices ?? raw.values)

  return {
    id,
    label: String(raw.label ?? raw.title ?? raw.name ?? id),
    type: ['select', 'radio'].includes(type)
      ? 'select'
      : ['textarea', 'multiline'].includes(type)
        ? 'textarea'
        : ['checkbox', 'boolean'].includes(type)
          ? 'checkbox'
          : ['number', 'integer', 'int'].includes(type)
            ? 'number'
            : 'text',
    required: Boolean(raw.required),
    options,
    placeholder: raw.placeholder ? String(raw.placeholder) : '',
    description: raw.description ?? raw.help_text ?? raw.hint ?? '',
  }
}

export function normalizeCustomFields(schema) {
  if (!schema) return []

  if (Array.isArray(schema)) {
    return schema.map((field, index) => normalizeField(field, `field_${index + 1}`)).filter(Boolean)
  }

  if (typeof schema !== 'object') return []

  if (Array.isArray(schema.fields)) return normalizeCustomFields(schema.fields)
  if (Array.isArray(schema.custom_fields)) return normalizeCustomFields(schema.custom_fields)

  if (schema.fields && typeof schema.fields === 'object') {
    return normalizeCustomFields(schema.fields)
  }

  return Object.entries(schema)
    .map(([key, value]) => {
      if (value && typeof value === 'object') return normalizeField({ id: key, ...value }, key)
      return null
    })
    .filter(Boolean)
}

export function hasCustomFields(event) {
  return normalizeCustomFields(event?.custom_fields_schema).length > 0
}
