import prismIncludeLanguages from '@theme-original/prism-include-languages';

export default function (Prism) {
  // A wildcard in a string, like "*/*", does not start a comment. The languages copy this rule on load.
  Prism.languages.clike.comment[0].pattern = /(^|[^\\*])\/\*[\s\S]*?(?:\*\/|$)/;
  prismIncludeLanguages(Prism);
}
