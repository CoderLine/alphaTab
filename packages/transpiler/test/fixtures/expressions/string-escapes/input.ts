/** @public */
export class StringEscapes {
    public lineEnds: string = 'a\n\r\u0085\u2028\u2029b';
    public controls: string = '\f\\f\t\u0000\ud83c';
    public templates: string = '$name ${name} $`name` $$';
}
