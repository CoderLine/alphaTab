/**
 * Lists the staccato articulations shortening how long a note is played.
 * @since 1.10.0
 * @public
 */
export enum StaccatoType {
    /**
     * The note is played with its full length.
     */
    None = 0,
    /**
     * The note is played detached and shortened (staccato dot).
     */
    Staccato = 1,
    /**
     * The note is played very detached and shorter than a staccato (staccatissimo wedge).
     */
    Staccatissimo = 2
}
