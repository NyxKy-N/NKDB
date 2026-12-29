"""Compare the native Rust kernel and packaged WASM with identical input bytes."""
from pathlib import Path
import random, struct, subprocess, tempfile, time
root = Path(__file__).resolve().parents[2]
source = (root/'next/geometry/relax.rs').as_posix()
with tempfile.TemporaryDirectory() as work:
    src = Path(work)/'check.rs'
    src.write_text(f'#[path="{source}"] mod geometry;\n'+"""
use std::io::{self, Read, Write};
fn main() {
    let mut input = Vec::new();
    io::stdin().read_to_end(&mut input).unwrap();
    let mut boxes: Vec<[f64;4]> = input.chunks_exact(32).map(|row|
        std::array::from_fn(|i| f64::from_le_bytes(row[i*8..i*8+8].try_into().unwrap()))
    ).collect();
    geometry::relax(&mut boxes);
    let mut out = io::BufWriter::new(io::stdout().lock());
    for x in boxes.iter().flatten(){out.write_all(&x.to_le_bytes()).unwrap();}
}
""",encoding="utf-8")
    subprocess.run(['rustc','--edition=2024','-O',src],cwd=work,check=True)
    exe = next(p for p in Path(work).glob('check*') if p.name in ('check','check.exe'))
    js = """
const fs=require('node:fs'), input=fs.readFileSync(0)
const lib=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[1]))).exports
const ptr=lib.reserve_boxes(input.length/32)
new Uint8Array(lib.memory.buffer,ptr,input.length).set(input)
lib.solve()
process.stdout.write(Buffer.from(lib.memory.buffer,ptr,input.length))
"""
    for n in (1,2,64,256,257,512,1024,4096):
        rng=random.Random(n)
        data=b''.join(struct.pack('<dddd',rng.randrange(-180,180)*8,rng.randrange(-180,180)*8,
                                  rng.randint(8,50),rng.randint(5,35)) for _ in range(n))
        start=time.perf_counter()
        native=subprocess.check_output([exe],input=data)
        middle=time.perf_counter()
        wasm=subprocess.check_output(['node','-e',js,root/'next/dist/assets/js/relax.wasm'],input=data)
        assert len(native)==len(data) and native==wasm,n
        print(n,'identical bytes',len(native),'process ms incl startup + I/O',round((middle-start)*1000,2),
              round((time.perf_counter()-middle)*1000,2))
