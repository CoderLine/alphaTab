import { FileLoadError } from '@coderline/alphatab/FileLoadError';

/**
 * The downloads of the web platform.
 * @target web
 * @internal
 */
export class FileDownload {
    /**
     * Downloads the file at `url`.
     * @param success Receives the data of a response with a 2xx status, or with the status 0 and data, which `file:`
     * URLs and the custom schemes of app shells report.
     * @param error Receives every other outcome, with the URL and the reason in the message.
     */
    public static start(
        url: string,
        success: (data: Uint8Array) => void,
        error: (error: FileLoadError) => void,
        progress: ((e: ProgressEvent) => void) | null = null
    ): void {
        const request: XMLHttpRequest = new XMLHttpRequest();
        const fail = () => {
            const reason =
                request.status === 0
                    ? 'No data received. The network or the server is not reachable, or CORS blocks the request.'
                    : `HTTP ${request.status} ${request.statusText}`.trim();
            error(new FileLoadError(`Could not load ${url}: ${reason}`, request));
        };
        request.open('GET', url, true, null, null);
        request.responseType = 'arraybuffer';
        request.onload = () => {
            const data = new Uint8Array(request.response);
            const status = request.status;
            if ((status >= 200 && status < 300) || (status === 0 && data.length > 0)) {
                success(data);
            } else {
                fail();
            }
        };
        request.onerror = fail;
        request.onprogress = progress;
        request.send();
    }
}
