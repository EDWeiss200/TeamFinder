import { Fragment } from 'react'

function renderInline(text) {
  const pattern = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g
  const parts = []
  let lastIndex = 0
  let match

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }

    const token = match[0]

    if (token.startsWith('**')) {
      parts.push(<strong key={match.index}>{token.slice(2, -2)}</strong>)
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      parts.push(
        <a key={match.index} href={link[2]} target="_blank" rel="noreferrer">
          {link[1]}
        </a>,
      )
    }

    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) parts.push(text.slice(lastIndex))

  return parts.map((part, index) => <Fragment key={index}>{part}</Fragment>)
}

/** Небольшой рендерер Markdown для описания события (заголовки, списки, **жирный**). */
function Markdown({ text, className }) {
  if (!text) return null

  const blocks = text.split(/\n{2,}/)
  const rendered = []
  let listItems = []
  let listKey = 0

  const flushList = () => {
    if (listItems.length === 0) return

    rendered.push(
      <ul className="markdown__list" key={`list-${listKey}`}>
        {listItems.map((item, index) => (
          <li key={index}>{renderInline(item)}</li>
        ))}
      </ul>,
    )

    listItems = []
    listKey += 1
  }

  blocks.forEach((block, blockIndex) => {
    const trimmed = block.trim()
    if (!trimmed) return

    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      flushList()
      rendered.push(<h3 key={`h-${blockIndex}`}>{renderInline(heading[2])}</h3>)
      return
    }

    const lines = trimmed.split('\n')
    const isList = lines.every((line) => /^\s*[-*]\s+/.test(line))

    if (isList) {
      listItems.push(...lines.map((line) => line.replace(/^\s*[-*]\s+/, '')))
      return
    }

    flushList()
    rendered.push(
      <p key={`p-${blockIndex}`}>
        {lines.map((line, lineIndex) => (
          <Fragment key={lineIndex}>
            {lineIndex > 0 && <br />}
            {renderInline(line)}
          </Fragment>
        ))}
      </p>,
    )
  })

  flushList()

  return <div className={className}>{rendered}</div>
}

export default Markdown
