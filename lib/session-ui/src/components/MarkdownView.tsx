import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export function MarkdownView({ content, className }: { content: string; className?: string }) {
  return (
    <div className={`prose prose-sm max-w-none dark:prose-invert prose-headings:font-semibold prose-a:text-primary ${className || ""}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>
        {content}
      </ReactMarkdown>
    </div>
  );
}
