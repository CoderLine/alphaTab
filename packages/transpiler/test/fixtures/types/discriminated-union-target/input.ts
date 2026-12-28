/**
 * Only available on the web.
 * @target web
 * @public
 */
export interface WebHandle {
    id: number;
}

/**
 * Variant members tagged `@target web` exist only in the web build, also when every variant declares them.
 * @discriminated op job.
 * @public
 */
export type JobMessage =
    | {
          op: 'job.start';
          name: string;
          /** @target web */
          handles?: WebHandle[];
          /** @target web */
          trace?: string;
      }
    | {
          op: 'job.stop';
          /** @target web */
          trace?: string;
      };

/**
 * @public
 */
export class JobSender {
    public start(name: string): JobMessage {
        return { op: 'job.start', name };
    }

    public stop(): JobMessage {
        return { op: 'job.stop' };
    }
}
