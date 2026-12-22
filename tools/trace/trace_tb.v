// Samples the pipelined core once per cycle and prints one line per cycle.
// build_trace.py turns that into assets/js/trace.js for the waveform on the site.
`timescale 1ns/1ps
module trace_tb;
  reg clk = 0, rst_n = 0;
  integer n;
  riscv_core_top #(.IMEM_FILE("")) dut (.clk(clk), .rst_n(rst_n));
  always #5 clk = ~clk;
  initial begin
    #20 rst_n = 1;
    #1;
    for (n = 0; n < 80; n = n + 1) begin
      $display("T %h %h %h %h %b %b %b %b %b %h %h %h %b %b %h %h %h %b %d %h",
        dut.pc_current, dut.instr, dut.if_id_pc, dut.id_ex_pc,
        dut.take_branch, dut.pc_write_en, dut.id_ex_flush, dut.forward_a, dut.forward_b,
        dut.alu_in1, dut.alu_in2, dut.alu_result,
        dut.ex_mem_mem_read, dut.ex_mem_mem_write, dut.ex_mem_alu_result, dut.ex_mem_rs2_data, dut.mem_read_data,
        dut.mem_wb_reg_write, dut.mem_wb_rd, dut.wb_write_data);
      #10;
    end
    $finish;
  end
endmodule
