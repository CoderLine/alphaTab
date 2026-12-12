/**
 * The build's only link to the lossless Vorbis re-packer (`src/vorbis`); the identity function
 * `(ogg: Uint8Array) => ogg` can stand in for it.
 */
export { repackVorbisStream } from 'src/vorbis/repack';
