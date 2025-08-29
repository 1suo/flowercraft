class VM {
  constructor(config, host) {
    this.host = host;
    this.config = config;
    this.registers = {};
    for (const [name, r] of Object.entries(config.registers)) {
      this.registers[name] = r.init;
    }

    // Instruction code map for fast lookup
    this.opcodeMap = {};
    config.instructions.forEach(instr => {
      this.opcodeMap[instr.code] = instr;
    });

    this.seq = [];
    this.seqLen = 0;
  }

  loadSequence(seq) {
    this.seq = seq.match(new RegExp(`.{1,${this.config.base}}`, 'g'));
    this.seqLen = this.seq.length;
    this.registers.P = 0;
    this.registers.L = 0;
  }

  step() {
    if (this.registers.P >= this.seqLen) return false;

    const code = this.seq[this.registers.P];
    const instr = this.opcodeMap[code];

    if (!instr) throw new Error(`Unknown opcode: ${code}`);

    const operand = instr.needsReg ? this.seq[this.registers.P + 1] : null;

    if (instr.needsReg) {
      // Map operand code to register
      const reg = Object.keys(this.config.encoding.regCodeMap)
        .find(k => this.config.encoding.regCodeMap[k] === operand);
      instr.exec(this.registers, reg, this.host);
      this.registers.P += 2; // skip opcode + operand
    } else {
      instr.exec(this.registers, null, this.host);
      this.registers.P += 1;
    }

    return true;
  }

  run(maxSteps = 1000) {
    let steps = 0;
    while (steps < maxSteps && this.step()) {
      steps++;
    }
  }
}

