// Lets TypeScript accept text imports of Markdown files, such as
// import RULES from "./coach-prompt.md" with { type: "text" }.

declare module "*.md" {
  const text: string;
  export default text;
}
