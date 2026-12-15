// Auteur - Zero-dependency pre-parsed bytecode expression VM for per-frame controllers and timelines.
// Parsed once at creation time into a flat instruction stream; evaluated with zero heap allocations per frame.
#pragma once
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <map>
#include <string>
#include <vector>

namespace ks::expr {

constexpr double kPi = 3.14159265358979323846;
constexpr double kTau = 6.28318530717958647692;
constexpr double kDegToRadD = 0.01745329251994329577;
constexpr double kRadToDegD = 57.2957795130823208768;

enum EntNeed : uint8_t {
    NEED_POS = 1 << 0,
    NEED_HEADING = 1 << 1,
    NEED_SPEED = 1 << 2,
    NEED_ALIVE = 1 << 3,
};

enum EntProp : uint16_t {
    PROP_X = 0,
    PROP_Y = 1,
    PROP_Z = 2,
    PROP_HEADING = 3,
    PROP_SPEED = 4,
    PROP_SPEED_KMH = 5,
    PROP_FX = 6,
    PROP_FY = 7,
    PROP_RX = 8,
    PROP_RY = 9,
    PROP_ALIVE = 10,
};

enum Op : uint8_t {
    OP_CONST = 0,
    OP_TIME,
    OP_DT,
    OP_FRAME,
    OP_PROGRESS,
    OP_PARAM,
    OP_TRACK,
    OP_ENT_PROP,
    OP_NEG,
    OP_ADD,
    OP_SUB,
    OP_MUL,
    OP_DIV,
    OP_MOD,
    OP_POW,
    OP_LT,
    OP_LE,
    OP_GT,
    OP_GE,
    OP_EQ,
    OP_NE,
    OP_JZ,
    OP_JMP,
    // 1-arg math
    OP_SIN, OP_COS, OP_TAN, OP_ASIN, OP_ACOS,
    OP_SIND, OP_COSD,
    OP_ABS, OP_SQRT, OP_FLOOR, OP_CEIL, OP_ROUND,
    OP_WRAP360, OP_WRAP180, OP_DEG, OP_RAD, OP_SIGN, OP_EXP, OP_LOG,
    // 2-arg math
    OP_ATAN2, OP_MIN, OP_MAX,
    // 3-arg math
    OP_CLAMP, OP_LERP, OP_SMOOTHSTEP,
};

struct Instr {
    Op op = OP_CONST;
    uint8_t arg0 = 0;
    uint16_t arg1 = 0;
    double imm = 0.0;
};

struct EntSnapshot {
    double x = 0, y = 0, z = 0;
    double headingDeg = 0;
    double speedMs = 0;
    double fx = 0, fy = 1;  // forward on XY: (-sin(h), cos(h))
    double rx = 1, ry = 0;  // right on XY:   (cos(h), sin(h))
    double alive = 0;
};

struct EvalContext {
    double t = 0.0;
    double dt = 0.0;
    double frame = 0.0;
    double progress = 0.0;
    const EntSnapshot* ents = nullptr;
    size_t entCount = 0;
    const double* params = nullptr;
    size_t paramCount = 0;
    const double* trackRegs = nullptr;
    size_t trackRegCount = 0;
};

struct CompileEnv {
    std::map<std::string, uint8_t> entities;       // alias -> slot index
    std::map<std::string, uint16_t> params;        // name -> param index
    std::map<std::string, uint16_t> trackRegs;     // "track.prop" -> register index
    std::vector<uint8_t> entityNeeds;              // per entity slot: bitmask of EntNeed
};

struct Program {
    bool isConst = true;
    double constVal = 0.0;
    uint32_t entMask = 0;  // entity slots referenced by non-alive properties
    std::vector<Instr> code;

    static Program literal(double v) {
        Program p;
        p.isConst = true;
        p.constVal = v;
        p.entMask = 0;
        return p;
    }

    double eval(const EvalContext& ctx) const {
        if (isConst) return constVal;
        double st[64];
        int sp = 0;
        const size_t n = code.size();
        for (size_t ip = 0; ip < n; ++ip) {
            const Instr& in = code[ip];
            switch (in.op) {
            case OP_CONST: st[sp++] = in.imm; break;
            case OP_TIME: st[sp++] = ctx.t; break;
            case OP_DT: st[sp++] = ctx.dt; break;
            case OP_FRAME: st[sp++] = ctx.frame; break;
            case OP_PROGRESS: st[sp++] = ctx.progress; break;
            case OP_PARAM: st[sp++] = (in.arg1 < ctx.paramCount) ? ctx.params[in.arg1] : 0.0; break;
            case OP_TRACK: st[sp++] = (in.arg1 < ctx.trackRegCount) ? ctx.trackRegs[in.arg1] : 0.0; break;
            case OP_ENT_PROP: {
                double v = 0.0;
                if (in.arg0 < ctx.entCount) {
                    const EntSnapshot& e = ctx.ents[in.arg0];
                    switch (in.arg1) {
                    case PROP_X: v = e.x; break;
                    case PROP_Y: v = e.y; break;
                    case PROP_Z: v = e.z; break;
                    case PROP_HEADING: v = e.headingDeg; break;
                    case PROP_SPEED: v = e.speedMs; break;
                    case PROP_SPEED_KMH: v = e.speedMs * 3.6; break;
                    case PROP_FX: v = e.fx; break;
                    case PROP_FY: v = e.fy; break;
                    case PROP_RX: v = e.rx; break;
                    case PROP_RY: v = e.ry; break;
                    case PROP_ALIVE: v = e.alive; break;
                    default: break;
                    }
                }
                st[sp++] = v;
                break;
            }
            case OP_NEG: st[sp - 1] = -st[sp - 1]; break;
            case OP_ADD: st[sp - 2] += st[sp - 1]; --sp; break;
            case OP_SUB: st[sp - 2] -= st[sp - 1]; --sp; break;
            case OP_MUL: st[sp - 2] *= st[sp - 1]; --sp; break;
            case OP_DIV: {
                const double d = st[--sp];
                st[sp - 1] = (std::fabs(d) > 1e-12) ? (st[sp - 1] / d) : 0.0;
                break;
            }
            case OP_MOD: {
                const double d = st[--sp];
                st[sp - 1] = (std::fabs(d) > 1e-12) ? std::fmod(st[sp - 1], d) : 0.0;
                break;
            }
            case OP_POW: {
                const double b = st[--sp];
                st[sp - 1] = std::pow(st[sp - 1], b);
                break;
            }
            case OP_LT: st[sp - 2] = (st[sp - 2] < st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_LE: st[sp - 2] = (st[sp - 2] <= st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_GT: st[sp - 2] = (st[sp - 2] > st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_GE: st[sp - 2] = (st[sp - 2] >= st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_EQ: st[sp - 2] = (st[sp - 2] == st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_NE: st[sp - 2] = (st[sp - 2] != st[sp - 1]) ? 1.0 : 0.0; --sp; break;
            case OP_JZ: {
                const double c = st[--sp];
                if (c == 0.0) ip = size_t(in.arg1) - 1;
                break;
            }
            case OP_JMP: ip = size_t(in.arg1) - 1; break;
            case OP_SIN: st[sp - 1] = std::sin(st[sp - 1]); break;
            case OP_COS: st[sp - 1] = std::cos(st[sp - 1]); break;
            case OP_TAN: st[sp - 1] = std::tan(st[sp - 1]); break;
            case OP_ASIN: st[sp - 1] = std::asin(std::max(-1.0, std::min(1.0, st[sp - 1]))); break;
            case OP_ACOS: st[sp - 1] = std::acos(std::max(-1.0, std::min(1.0, st[sp - 1]))); break;
            case OP_SIND: st[sp - 1] = std::sin(st[sp - 1] * kDegToRadD); break;
            case OP_COSD: st[sp - 1] = std::cos(st[sp - 1] * kDegToRadD); break;
            case OP_ABS: st[sp - 1] = std::fabs(st[sp - 1]); break;
            case OP_SQRT: st[sp - 1] = st[sp - 1] > 0.0 ? std::sqrt(st[sp - 1]) : 0.0; break;
            case OP_FLOOR: st[sp - 1] = std::floor(st[sp - 1]); break;
            case OP_CEIL: st[sp - 1] = std::ceil(st[sp - 1]); break;
            case OP_ROUND: st[sp - 1] = std::round(st[sp - 1]); break;
            case OP_WRAP360: {
                double a = std::fmod(st[sp - 1], 360.0);
                if (a < 0.0) a += 360.0;
                st[sp - 1] = a;
                break;
            }
            case OP_WRAP180: {
                double a = std::fmod(st[sp - 1] + 180.0, 360.0);
                if (a < 0.0) a += 360.0;
                st[sp - 1] = a - 180.0;
                break;
            }
            case OP_DEG: st[sp - 1] *= kRadToDegD; break;
            case OP_RAD: st[sp - 1] *= kDegToRadD; break;
            case OP_SIGN: st[sp - 1] = (st[sp - 1] > 0.0) ? 1.0 : ((st[sp - 1] < 0.0) ? -1.0 : 0.0); break;
            case OP_EXP: st[sp - 1] = std::exp(st[sp - 1]); break;
            case OP_LOG: st[sp - 1] = st[sp - 1] > 1e-12 ? std::log(st[sp - 1]) : 0.0; break;
            case OP_ATAN2: {
                const double x = st[--sp];
                st[sp - 1] = std::atan2(st[sp - 1], x);
                break;
            }
            case OP_MIN: {
                const double b = st[--sp];
                st[sp - 1] = std::min(st[sp - 1], b);
                break;
            }
            case OP_MAX: {
                const double b = st[--sp];
                st[sp - 1] = std::max(st[sp - 1], b);
                break;
            }
            case OP_CLAMP: {
                const double hi = st[--sp], lo = st[--sp];
                st[sp - 1] = std::max(lo, std::min(hi, st[sp - 1]));
                break;
            }
            case OP_LERP: {
                const double u = st[--sp], b = st[--sp];
                st[sp - 1] = st[sp - 1] + (b - st[sp - 1]) * u;
                break;
            }
            case OP_SMOOTHSTEP: {
                const double x = st[--sp], e1 = st[--sp], e0 = st[sp - 1];
                const double u = std::fabs(e1 - e0) > 1e-12 ? std::max(0.0, std::min(1.0, (x - e0) / (e1 - e0))) : 0.0;
                st[sp - 1] = u * u * (3.0 - 2.0 * u);
                break;
            }
            }
        }
        const double res = sp > 0 ? st[sp - 1] : 0.0;
        return res;
    }
};

class Parser {
    const std::string& src;
    size_t pos = 0;
    CompileEnv& env;
    std::vector<Instr> out;
    std::string& err;
    int depth = 0;
    int curStack = 0;
    int maxStack = 0;
    uint32_t entMask = 0;
    bool hasRuntime = false;

    void ws() {
        while (pos < src.size() && std::isspace(static_cast<unsigned char>(src[pos]))) ++pos;
    }
    bool match(const char* tok) {
        ws();
        const size_t len = std::strlen(tok);
        if (pos + len <= src.size() && src.compare(pos, len, tok) == 0) {
            pos += len;
            return true;
        }
        return false;
    }
    bool peekChar(char c) {
        ws();
        return pos < src.size() && src[pos] == c;
    }
    bool fail(const std::string& msg) {
        if (err.empty()) err = "expr at col " + std::to_string(pos + 1) + ": " + msg;
        return false;
    }
    static int stackDelta(Op op) {
        if (op <= OP_ENT_PROP) return +1;
        if (op == OP_NEG || (op >= OP_SIN && op <= OP_LOG) || op == OP_JMP) return 0;
        if (op == OP_CLAMP || op == OP_LERP || op == OP_SMOOTHSTEP) return -2;
        return -1;
    }
    bool emit(Op op, uint8_t a0 = 0, uint16_t a1 = 0, double imm = 0.0) {
        if (out.size() >= 256) return fail("expression exceeds 256 bytecode instructions");
        if (op >= OP_TIME && op <= OP_ENT_PROP) hasRuntime = true;
        if (op == OP_ENT_PROP && a1 != PROP_ALIVE && a0 < 32) entMask |= (1u << a0);
        curStack += stackDelta(op);
        if (curStack < 0) return fail("expression stack underflow");
        if (curStack > 64) return fail("expression exceeds 64-slot operand stack");
        if (curStack > maxStack) maxStack = curStack;
        out.push_back(Instr{op, a0, a1, imm});
        return true;
    }

    bool parseTernary() {
        if (++depth > 48) return fail("expression nested too deeply");
        struct Guard { int& d; ~Guard() { --d; } } g{depth};
        if (!parseCompare()) return false;
        if (match("?")) {
            const size_t jzAt = out.size();
            if (!emit(OP_JZ, 0, 0)) return false;
            const int stackBeforeBranch = curStack;
            if (!parseTernary()) return false;
            if (!match(":")) return fail("expected ':' in ternary expression");
            const size_t jmpAt = out.size();
            if (!emit(OP_JMP, 0, 0)) return false;
            out[jzAt].arg1 = uint16_t(out.size());
            curStack = stackBeforeBranch;
            if (!parseTernary()) return false;
            out[jmpAt].arg1 = uint16_t(out.size());
        }
        return true;
    }

    bool parseCompare() {
        if (!parseAddSub()) return false;
        for (;;) {
            if (match("<=")) { if (!parseAddSub() || !emit(OP_LE)) return false; }
            else if (match(">=")) { if (!parseAddSub() || !emit(OP_GE)) return false; }
            else if (match("==")) { if (!parseAddSub() || !emit(OP_EQ)) return false; }
            else if (match("!=")) { if (!parseAddSub() || !emit(OP_NE)) return false; }
            else if (match("<")) { if (!parseAddSub() || !emit(OP_LT)) return false; }
            else if (match(">")) { if (!parseAddSub() || !emit(OP_GT)) return false; }
            else break;
        }
        return true;
    }

    bool parseAddSub() {
        if (!parseMulDiv()) return false;
        for (;;) {
            if (match("+")) { if (!parseMulDiv() || !emit(OP_ADD)) return false; }
            else if (match("-")) { if (!parseMulDiv() || !emit(OP_SUB)) return false; }
            else break;
        }
        return true;
    }

    bool parseMulDiv() {
        if (!parsePow()) return false;
        for (;;) {
            if (match("*")) { if (!parsePow() || !emit(OP_MUL)) return false; }
            else if (match("/")) { if (!parsePow() || !emit(OP_DIV)) return false; }
            else if (match("%")) { if (!parsePow() || !emit(OP_MOD)) return false; }
            else break;
        }
        return true;
    }

    bool parsePow() {
        if (!parseUnary()) return false;
        if (match("^")) {
            if (++depth > 48) return fail("expression nested too deeply");
            struct Guard { int& d; ~Guard() { --d; } } g{depth};
            if (!parsePow() || !emit(OP_POW)) return false;
        }
        return true;
    }

    bool parseUnary() {
        if (match("+")) {
            if (++depth > 48) return fail("expression nested too deeply");
            struct Guard { int& d; ~Guard() { --d; } } g{depth};
            return parseUnary();
        }
        if (match("-")) {
            if (++depth > 48) return fail("expression nested too deeply");
            struct Guard { int& d; ~Guard() { --d; } } g{depth};
            if (!parseUnary() || !emit(OP_NEG)) return false;
            return true;
        }
        return parsePrimary();
    }

    bool parseIdent(std::string& id) {
        ws();
        if (pos >= src.size() || !(std::isalpha(static_cast<unsigned char>(src[pos])) || src[pos] == '_')) return false;
        const size_t start = pos;
        while (pos < src.size() && (std::isalnum(static_cast<unsigned char>(src[pos])) || src[pos] == '_')) ++pos;
        id = src.substr(start, pos - start);
        return true;
    }

    bool parsePrimary() {
        ws();
        if (++depth > 48) return fail("expression nested too deeply");
        struct Guard { int& d; ~Guard() { --d; } } g{depth};

        if (match("(")) {
            if (!parseTernary()) return false;
            if (!match(")")) return fail("expected ')'");
            return true;
        }
        if (pos < src.size() && (std::isdigit(static_cast<unsigned char>(src[pos])) || src[pos] == '.')) {
            char* end = nullptr;
            const double val = std::strtod(src.c_str() + pos, &end);
            if (end == src.c_str() + pos) return fail("bad number");
            pos = size_t(end - src.c_str());
            return emit(OP_CONST, 0, 0, val);
        }
        std::string id;
        if (!parseIdent(id)) return fail("expected number, identifier, or '('");

        // Function call
        if (match("(")) {
            int argc = 0;
            if (!peekChar(')')) {
                for (;;) {
                    if (!parseTernary()) return false;
                    ++argc;
                    if (!match(",")) break;
                }
            }
            if (!match(")")) return fail("expected ')' after arguments to " + id);
            auto checkArgc = [&](int want) -> bool {
                if (argc != want) return fail(id + " expects " + std::to_string(want) + " argument(s), got " + std::to_string(argc));
                return true;
            };
            if (id == "sin") return checkArgc(1) && emit(OP_SIN);
            if (id == "cos") return checkArgc(1) && emit(OP_COS);
            if (id == "tan") return checkArgc(1) && emit(OP_TAN);
            if (id == "asin") return checkArgc(1) && emit(OP_ASIN);
            if (id == "acos") return checkArgc(1) && emit(OP_ACOS);
            if (id == "sind") return checkArgc(1) && emit(OP_SIND);
            if (id == "cosd") return checkArgc(1) && emit(OP_COSD);
            if (id == "abs") return checkArgc(1) && emit(OP_ABS);
            if (id == "sqrt") return checkArgc(1) && emit(OP_SQRT);
            if (id == "floor") return checkArgc(1) && emit(OP_FLOOR);
            if (id == "ceil") return checkArgc(1) && emit(OP_CEIL);
            if (id == "round") return checkArgc(1) && emit(OP_ROUND);
            if (id == "wrap360") return checkArgc(1) && emit(OP_WRAP360);
            if (id == "wrap180") return checkArgc(1) && emit(OP_WRAP180);
            if (id == "deg") return checkArgc(1) && emit(OP_DEG);
            if (id == "rad") return checkArgc(1) && emit(OP_RAD);
            if (id == "sign") return checkArgc(1) && emit(OP_SIGN);
            if (id == "exp") return checkArgc(1) && emit(OP_EXP);
            if (id == "log") return checkArgc(1) && emit(OP_LOG);
            if (id == "atan2") return checkArgc(2) && emit(OP_ATAN2);
            if (id == "min") return checkArgc(2) && emit(OP_MIN);
            if (id == "max") return checkArgc(2) && emit(OP_MAX);
            if (id == "mod") return checkArgc(2) && emit(OP_MOD);
            if (id == "pow") return checkArgc(2) && emit(OP_POW);
            if (id == "clamp") return checkArgc(3) && emit(OP_CLAMP);
            if (id == "lerp") return checkArgc(3) && emit(OP_LERP);
            if (id == "smoothstep") return checkArgc(3) && emit(OP_SMOOTHSTEP);
            return fail("unknown function \"" + id + "\"");
        }

        // Member read: entity.prop, params.name, or track.channel
        if (match(".")) {
            std::string prop;
            if (!parseIdent(prop)) return fail("expected property name after '" + id + ".'");
            if (id == "params" || id == "p") {
                auto pit = env.params.find(prop);
                if (pit == env.params.end()) return fail("unknown param \"" + prop + "\"");
                return emit(OP_PARAM, 0, pit->second);
            }
            auto eit = env.entities.find(id);
            if (eit != env.entities.end()) {
                const uint8_t slot = eit->second;
                if (slot >= env.entityNeeds.size()) env.entityNeeds.resize(size_t(slot) + 1, 0);
                uint16_t pid = 0;
                uint8_t need = 0;
                if (prop == "x") { pid = PROP_X; need = NEED_POS; }
                else if (prop == "y") { pid = PROP_Y; need = NEED_POS; }
                else if (prop == "z") { pid = PROP_Z; need = NEED_POS; }
                else if (prop == "heading" || prop == "h") { pid = PROP_HEADING; need = NEED_HEADING; }
                else if (prop == "speed") { pid = PROP_SPEED; need = NEED_SPEED; }
                else if (prop == "speedKmh" || prop == "kmh") { pid = PROP_SPEED_KMH; need = NEED_SPEED; }
                else if (prop == "fx") { pid = PROP_FX; need = NEED_HEADING; }
                else if (prop == "fy") { pid = PROP_FY; need = NEED_HEADING; }
                else if (prop == "rx") { pid = PROP_RX; need = NEED_HEADING; }
                else if (prop == "ry") { pid = PROP_RY; need = NEED_HEADING; }
                else if (prop == "alive") { pid = PROP_ALIVE; need = NEED_ALIVE; }
                else return fail("unknown entity property \"" + prop + "\" (use x, y, z, heading, speed, speedKmh, fx, fy, rx, ry, alive)");
                env.entityNeeds[slot] |= need;
                return emit(OP_ENT_PROP, slot, pid);
            }
            const std::string full = id + "." + prop;
            auto tit = env.trackRegs.find(full);
            if (tit != env.trackRegs.end()) {
                return emit(OP_TRACK, 0, tit->second);
            }
            return fail("unknown entity or track \"" + id + "\" in \"" + full + "\"");
        }

        // Built-in variables & constants
        if (id == "t") return emit(OP_TIME);
        if (id == "dt") return emit(OP_DT);
        if (id == "frame") return emit(OP_FRAME);
        if (id == "progress") return emit(OP_PROGRESS);
        if (id == "pi" || id == "PI") return emit(OP_CONST, 0, 0, kPi);
        if (id == "tau" || id == "TAU") return emit(OP_CONST, 0, 0, kTau);
        if (id == "deg2rad") return emit(OP_CONST, 0, 0, kDegToRadD);
        if (id == "rad2deg") return emit(OP_CONST, 0, 0, kRadToDegD);

        // Bare param or track value shorthand
        auto pit = env.params.find(id);
        if (pit != env.params.end()) return emit(OP_PARAM, 0, pit->second);
        auto tit = env.trackRegs.find(id + ".value");
        if (tit != env.trackRegs.end()) return emit(OP_TRACK, 0, tit->second);
        return fail("unknown identifier \"" + id + "\"");
    }

public:
    Parser(const std::string& s, CompileEnv& e, std::string& er) : src(s), env(e), err(er) {}

    bool compile(Program& prog) {
        if (src.size() > 256) return fail("expression exceeds 256 characters");
        if (!parseTernary()) return false;
        ws();
        if (pos < src.size()) return fail("unexpected trailing text \"" + src.substr(pos, 16) + "\"");
        if (curStack != 1) return fail("malformed expression stack");
        // Verify all jump targets are strictly forward so evaluation always terminates within code.size() steps.
        for (size_t ip = 0; ip < out.size(); ++ip) {
            if ((out[ip].op == OP_JZ || out[ip].op == OP_JMP) &&
                (out[ip].arg1 <= ip || out[ip].arg1 > out.size())) {
                return fail("invalid branch target");
            }
        }
        if (!hasRuntime) {
            Program tmp;
            tmp.isConst = false;
            tmp.code = std::move(out);
            EvalContext empty{};
            const double val = tmp.eval(empty);
            if (!std::isfinite(val)) return fail("constant expression is not finite");
            prog = Program::literal(val);
            return true;
        }
        prog.isConst = false;
        prog.constVal = 0.0;
        prog.entMask = entMask;
        prog.code = std::move(out);
        return true;
    }
};

inline bool compile(const std::string& exprStr, CompileEnv& env, Program& out, std::string& err) {
    if (exprStr.empty()) { err = "empty expression"; return false; }
    Parser p(exprStr, env, err);
    return p.compile(out);
}

}  // namespace ks::expr
