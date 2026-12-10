//! The engine and the strong bot as a library: built as WebAssembly for the web app (`wasm`), the same code the
//! command-line tool (`main.rs`) uses for self-play, the meta and the benchmarks.
pub mod engine;
pub mod features;
pub mod ismcts;
pub mod loader;
pub mod mcts;
pub mod nn;
pub mod parity3v3;
pub mod types;
pub mod wasm;
