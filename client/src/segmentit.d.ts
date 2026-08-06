declare module 'segmentit' {
  export class Segment {
    doSegment(text: string, options?: { simple?: boolean }): string[] | unknown[];
  }
  export function useDefault(segment: Segment): void;
}
