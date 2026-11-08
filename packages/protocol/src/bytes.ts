/** Thrown for any malformed message. Callers drop the message (and maybe the peer); never crash. */
export class ProtocolError extends Error {
  override readonly name = 'ProtocolError';
}

/** Little-endian binary writer that grows as needed. */
export class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;

  constructor(initial = 256) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }

  private ensure(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): this {
    this.ensure(1);
    this.view.setUint8(this.pos, v);
    this.pos += 1;
    return this;
  }

  u16(v: number): this {
    this.ensure(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
    return this;
  }

  i16(v: number): this {
    this.ensure(2);
    this.view.setInt16(this.pos, v, true);
    this.pos += 2;
    return this;
  }

  u32(v: number): this {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
    return this;
  }

  i32(v: number): this {
    this.ensure(4);
    this.view.setInt32(this.pos, v | 0, true);
    this.pos += 4;
    return this;
  }

  f64(v: number): this {
    this.ensure(8);
    this.view.setFloat64(this.pos, v, true);
    this.pos += 8;
    return this;
  }

  bytes(b: Uint8Array): this {
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
    return this;
  }

  /** u16 length, then int32 values. */
  i32Array(a: Int32Array): this {
    if (a.length > 0xffff) throw new ProtocolError('int32 array too long');
    this.u16(a.length);
    for (let i = 0; i < a.length; i++) this.i32(a[i]!);
    return this;
  }

  /**
   * u16 count, then each int32 as a zigzag LEB128 varint: small magnitudes
   * (flags, timers, velocities) take 1-2 bytes instead of 4.
   */
  varIntArray(a: Int32Array): this {
    if (a.length > 0xffff) throw new ProtocolError('int32 array too long');
    this.u16(a.length);
    for (let i = 0; i < a.length; i++) {
      let z = ((a[i]! << 1) ^ (a[i]! >> 31)) >>> 0;
      while (z >= 0x80) {
        this.u8((z & 0x7f) | 0x80);
        z >>>= 7;
      }
      this.u8(z);
    }
    return this;
  }

  /** u8 length, then printable ASCII only (ids and names; nothing to escape or normalise). */
  ascii(s: string, maxLen: number): this {
    if (s.length > maxLen) throw new ProtocolError(`string longer than ${maxLen}`);
    this.u8(s.length);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c < 0x20 || c > 0x7e) throw new ProtocolError('string must be printable ASCII');
      this.u8(c);
    }
    return this;
  }

  finish(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}

/** Bounds-checked reader: every read past the end throws ProtocolError. */
export class ByteReader {
  private readonly view: DataView;
  private pos = 0;

  constructor(private readonly buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  private need(n: number): void {
    if (this.pos + n > this.buf.length) throw new ProtocolError('message truncated');
  }

  u8(): number {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }

  u16(): number {
    this.need(2);
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  i16(): number {
    this.need(2);
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }

  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  i32(): number {
    this.need(4);
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64(): number {
    this.need(8);
    const v = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    if (!Number.isFinite(v)) throw new ProtocolError('non-finite number');
    return v;
  }

  bytes(n: number): Uint8Array {
    this.need(n);
    const out = this.buf.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  i32Array(maxLen: number): Int32Array {
    const n = this.u16();
    if (n > maxLen) throw new ProtocolError(`int32 array longer than ${maxLen}`);
    this.need(n * 4);
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) out[i] = this.i32();
    return out;
  }

  varIntArray(maxLen: number): Int32Array {
    const n = this.u16();
    if (n > maxLen) throw new ProtocolError(`int32 array longer than ${maxLen}`);
    const out = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      let z = 0;
      for (let shift = 0; ; shift += 7) {
        if (shift > 28) throw new ProtocolError('varint too long');
        const b = this.u8();
        z |= (b & 0x7f) << shift;
        if (!(b & 0x80)) break;
      }
      out[i] = (z >>> 1) ^ -(z & 1);
    }
    return out;
  }

  ascii(maxLen: number): string {
    const n = this.u8();
    if (n > maxLen) throw new ProtocolError(`string longer than ${maxLen}`);
    let s = '';
    for (let i = 0; i < n; i++) {
      const c = this.u8();
      if (c < 0x20 || c > 0x7e) throw new ProtocolError('string must be printable ASCII');
      s += String.fromCharCode(c);
    }
    return s;
  }

  /** Rejects trailing garbage. */
  end(): void {
    if (this.pos !== this.buf.length) throw new ProtocolError('trailing bytes');
  }
}
