import { StringBuilder } from '@coderline/alphatab/io/StringBuilder';
import { type XmlNode, XmlNodeType } from '@coderline/alphatab/xml/XmlNode';

/**
 * @internal
 */
export class XmlWriter {
    private readonly _result: StringBuilder = new StringBuilder();
    private _indention: string;
    private _xmlHeader: boolean;

    private _isStartOfLine: boolean;
    private _currentIndention: string;

    public constructor(indention: string, xmlHeader: boolean) {
        this._indention = indention;
        this._xmlHeader = xmlHeader;
        this._currentIndention = '';
        this._isStartOfLine = true;
    }

    public writeNode(xml: XmlNode) {
        switch (xml.nodeType) {
            case XmlNodeType.Element:
                if (this._result.length > 0) {
                    this._writeLine();
                }
                this._write(`<${xml.localName}`);
                if (xml.hasAttributes) {
                    for (const [name, value] of xml.attributes) {
                        this._write(` ${name}="`);
                        this._writeEscaped(value, true);
                        this._write('"');
                    }
                }

                const children = xml.childNodes;
                if (children.length > 0) {
                    this._write('>');
                    this._indent();
                    for (const child of children) {
                        this.writeNode(child);
                    }
                    this._unindend();
                    this._writeLine();
                    this._write(`</${xml.localName}>`);
                } else if (!xml.hasText) {
                    this._write('/>');
                } else {
                    this._write('>');
                    if (xml.isCData) {
                        this._write(`<![CDATA[${xml.innerText}]]>`);
                    } else {
                        this._writeEscaped(xml.innerText, false);
                    }
                    this._write(`</${xml.localName}>`);
                }
                break;
            case XmlNodeType.Document:
                if (this._xmlHeader) {
                    this._write('<?xml version="1.0" encoding="utf-8"?>');
                }
                for (const child of xml.childNodes) {
                    this.writeNode(child);
                }
                break;
            case XmlNodeType.DocumentType:
                this._writeLine();
                this._write(`<!DOCTYPE ${xml.innerText}>`);
                break;
            case XmlNodeType.Comment:
                this._writeLine();
                this._write(`<!-- ${xml.innerText} -->`);
                break;
        }
    }

    private _unindend() {
        this._currentIndention = this._currentIndention.substr(
            0,
            this._currentIndention.length - this._indention.length
        );
    }
    private _indent() {
        this._currentIndention += this._indention;
    }

    private _writeEscaped(value: string, isAttribute: boolean) {
        let segmentStart = 0;
        for (let i = 0; i < value.length; i++) {
            const escaped = XmlWriter._escape(value.charCodeAt(i), isAttribute);
            if (escaped !== null) {
                this._result.append(value.substring(segmentStart, i));
                this._result.append(escaped);
                segmentStart = i + 1;
            }
        }
        this._result.append(value.substring(segmentStart));
    }

    private static _escape(c: number, isAttribute: boolean): string | null {
        switch (c) {
            case 0x3c /* < */:
                return '&lt;';
            case 0x3e /* > */:
                // only required in attributes, in text it is kept as written (e.g. Guitar Pro writes <MultiVoice>1></MultiVoice>)
                return isAttribute ? '&gt;' : null;
            case 0x26 /* & */:
                return '&amp;';
            case 0x27 /* ' */:
                return isAttribute ? '&apos;' : null;
            case 0x22 /* " */:
                return isAttribute ? '&quot;' : null;
            default:
                return null;
        }
    }

    public static write(xml: XmlNode, indention: string, xmlHeader: boolean): string {
        const writer = new XmlWriter(indention, xmlHeader);
        writer.writeNode(xml);
        return writer.toString();
    }

    private _write(s: string) {
        if (this._isStartOfLine) {
            this._result.append(this._currentIndention);
        }
        this._result.append(s);
        this._isStartOfLine = false;
    }

    private _writeLine(s: string | null = null) {
        if (s) {
            this._write(s);
        }
        if (this._indention.length > 0 && !this._isStartOfLine) {
            this._result.append('\n');
            this._isStartOfLine = true;
        }
    }

    public toString() {
        return this._result.toString().trimRight();
    }
}
