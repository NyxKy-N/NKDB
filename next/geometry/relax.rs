// Pure geometry shared by desktop and wasm32. Never takes model identifiers.
pub fn relax(boxes: &mut [[f64; 4]]) {
    let mut order: Vec<_> = (0..boxes.len()).collect();
    let mut lower = vec![0.; boxes.len()];
    let sweep = boxes.len() > 256;
    for _ in 0..28 {
        if sweep {
            for (i, b) in boxes.iter().enumerate() {
                lower[i] = b[1] - b[3]
            }
            order.sort_by(|&a, &b| {
                lower[a]
                    .partial_cmp(&lower[b])
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        let mut moved = false;
        for (i, &ai) in order.iter().enumerate() {
            let mut a = boxes[ai];
            for &bi in &order[i + 1..] {
                if sweep && lower[bi] >= a[1] + a[3] {
                    break;
                }
                let b = &mut boxes[bi];
                let ox = a[2] + b[2] - (b[0] - a[0]).abs();
                let oy = a[3] + b[3] - (b[1] - a[1]).abs();
                if ox > 0. && oy > 0. {
                    moved = true;
                    let (axis, depth) = if oy <= ox * 1.6 { (1, oy) } else { (0, ox) };
                    let offset = if b[axis] >= a[axis] { 1. } else { -1. } * (depth / 2. + 1.);
                    a[axis] -= offset;
                    b[axis] += offset;
                }
            }
            boxes[ai] = a;
        }
        if !moved {
            break;
        }
    }
}
#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;
    thread_local! {static BOXES:RefCell<Vec<[f64;4]>>=const{RefCell::new(Vec::new())};}
    #[unsafe(no_mangle)]
    pub extern "C" fn reserve_boxes(n: usize) -> usize {
        if n > 65536 {
            return 0;
        }
        BOXES.with_borrow_mut(|b| {
            b.resize(n, [0.; 4]);
            b.as_mut_ptr() as usize
        })
    }
    #[unsafe(no_mangle)]
    pub extern "C" fn solve() {
        BOXES.with_borrow_mut(|b| super::relax(b))
    }
}
#[test]
fn separates_halos() {
    let mut rows = [[0., 0., 20., 10.], [0., 0., 20., 10.]];
    relax(&mut rows);
    assert_eq!(rows[0][1], -11.);
    assert_eq!(rows[1][1], 11.);
}
