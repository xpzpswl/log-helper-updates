declare module 'htmlhint' {
  class HTMLParser {
    addListener(type: string, listener: (event: any) => void): void;
    parse(html: string): void;
  }
  const htmlhint: {
    HTMLParser: typeof HTMLParser;
    HTMLHint: { verify(html: string, ruleset?: Record<string, unknown>): any[] };
  };
  export default htmlhint;
}
