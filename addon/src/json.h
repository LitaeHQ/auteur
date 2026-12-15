// Auteur - a small JSON value: enough for one request or response per line. No dependencies.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstring>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <utility>
#include <vector>

struct Json {
    enum Type : uint8_t { Null, Bool, Num, Str, Arr, Obj };
    Type t = Null;
    bool b = false;
    double n = 0;
    std::string s;
    std::vector<Json> a;
    std::vector<std::pair<std::string, Json>> o;

    Json() = default;
    Json(bool v) : t(Bool), b(v) {}
    Json(double v) : t(Num), n(v) {}
    Json(int v) : t(Num), n(v) {}
    Json(unsigned v) : t(Num), n(v) {}
    Json(long long v) : t(Num), n(double(v)) {}
    Json(const char* v) : t(Str), s(v ? v : "") {}
    Json(std::string v) : t(Str), s(std::move(v)) {}
    static Json array() { Json j; j.t = Arr; return j; }
    static Json object() { Json j; j.t = Obj; return j; }

    bool isNull() const { return t == Null; }
    bool isNum() const { return t == Num; }
    bool isStr() const { return t == Str; }
    bool isObj() const { return t == Obj; }
    bool isArr() const { return t == Arr; }

    Json& set(const char* key, Json v) {
        t = Obj;
        for (auto& kv : o)
            if (kv.first == key) { kv.second = std::move(v); return *this; }
        o.emplace_back(key, std::move(v));
        return *this;
    }
    Json& push(Json v) {
        t = Arr;
        a.push_back(std::move(v));
        return *this;
    }
    const Json* get(const char* key) const {
        if (t != Obj) return nullptr;
        for (auto& kv : o)
            if (kv.first == key) return &kv.second;
        return nullptr;
    }
    bool has(const char* key) const { return get(key) != nullptr; }
    double num(const char* key, double def) const {
        const Json* v = get(key);
        if (!v) return def;
        if (v->t == Num) return v->n;
        if (v->t == Bool) return v->b ? 1 : 0;
        return def;
    }
    bool boolean(const char* key, bool def) const {
        const Json* v = get(key);
        if (!v) return def;
        if (v->t == Bool) return v->b;
        if (v->t == Num) return v->n != 0;
        return def;
    }
    std::string str(const char* key, const char* def = "") const {
        const Json* v = get(key);
        return v && v->t == Str ? v->s : std::string(def);
    }

    // ---- writing ----
    static void quote(const std::string& in, std::string& out) {
        out += '"';
        for (unsigned char c : in) {
            switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char b[8];
                    snprintf(b, sizeof b, "\\u%04x", c);
                    out += b;
                } else {
                    out += char(c);
                }
            }
        }
        out += '"';
    }
    void write(std::string& out) const {
        switch (t) {
        case Null: out += "null"; break;
        case Bool: out += b ? "true" : "false"; break;
        case Num: {
            char buf[40];
            if (!std::isfinite(n)) { out += "null"; break; }
            if (n == std::floor(n) && std::fabs(n) < 9.0e15) snprintf(buf, sizeof buf, "%.0f", n);
            else snprintf(buf, sizeof buf, "%.9g", n);
            out += buf;
            break;
        }
        case Str: quote(s, out); break;
        case Arr:
            out += '[';
            for (size_t i = 0; i < a.size(); ++i) {
                if (i) out += ',';
                a[i].write(out);
            }
            out += ']';
            break;
        case Obj:
            out += '{';
            for (size_t i = 0; i < o.size(); ++i) {
                if (i) out += ',';
                quote(o[i].first, out);
                out += ':';
                o[i].second.write(out);
            }
            out += '}';
            break;
        }
    }
    std::string dump() const {
        std::string out;
        write(out);
        return out;
    }

    // ---- reading ----
    static bool parse(const std::string& text, Json& out, std::string& err) {
        Parser p{text.data(), text.data() + text.size(), {}, 0};
        if (!p.value(out)) { err = p.err.empty() ? "bad JSON" : p.err; return false; }
        p.ws();
        if (p.at != p.end) { err = "text after the JSON value"; return false; }
        return true;
    }

private:
    struct Parser {
        const char* at;
        const char* end;
        std::string err;
        int depth;

        void ws() { while (at < end && (*at == ' ' || *at == '\t' || *at == '\n' || *at == '\r')) ++at; }
        bool fail(const char* why) { if (err.empty()) err = why; return false; }
        bool lit(const char* word) {
            const size_t n = strlen(word);
            if (size_t(end - at) < n || memcmp(at, word, n) != 0) return fail("bad JSON literal");
            at += n;
            return true;
        }
        static void utf8(uint32_t cp, std::string& out) {
            if (cp < 0x80) out += char(cp);
            else if (cp < 0x800) { out += char(0xC0 | (cp >> 6)); out += char(0x80 | (cp & 0x3F)); }
            else if (cp < 0x10000) { out += char(0xE0 | (cp >> 12)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
            else { out += char(0xF0 | (cp >> 18)); out += char(0x80 | ((cp >> 12) & 0x3F)); out += char(0x80 | ((cp >> 6) & 0x3F)); out += char(0x80 | (cp & 0x3F)); }
        }
        bool hex4(uint32_t& v) {
            if (end - at < 4) return fail("bad \\u escape");
            v = 0;
            for (int i = 0; i < 4; ++i) {
                const char c = *at++;
                v <<= 4;
                if (c >= '0' && c <= '9') v |= uint32_t(c - '0');
                else if (c >= 'a' && c <= 'f') v |= uint32_t(c - 'a' + 10);
                else if (c >= 'A' && c <= 'F') v |= uint32_t(c - 'A' + 10);
                else return fail("bad \\u escape");
            }
            return true;
        }
        bool string(std::string& out) {
            if (at >= end || *at != '"') return fail("expected a string");
            ++at;
            while (at < end && *at != '"') {
                if (*at != '\\') { out += *at++; continue; }
                if (++at >= end) return fail("unfinished escape");
                const char c = *at++;
                switch (c) {
                case 'n': out += '\n'; break;
                case 't': out += '\t'; break;
                case 'r': out += '\r'; break;
                case 'b': out += '\b'; break;
                case 'f': out += '\f'; break;
                case 'u': {
                    uint32_t cp;
                    if (!hex4(cp)) return false;
                    if (cp >= 0xD800 && cp < 0xDC00 && end - at >= 6 && at[0] == '\\' && at[1] == 'u') {
                        at += 2;
                        uint32_t lo;
                        if (!hex4(lo)) return false;
                        cp = 0x10000 + ((cp - 0xD800) << 10) + (lo - 0xDC00);
                    }
                    utf8(cp, out);
                    break;
                }
                default: out += c;  // \" \\ \/
                }
            }
            if (at >= end) return fail("unfinished string");
            ++at;
            return true;
        }
        bool value(Json& out) {
            if (++depth > 64) return fail("JSON nested too deep");
            ws();
            if (at >= end) return fail("empty JSON");
            bool ok = true;
            const char c = *at;
            if (c == '{') {
                ++at;
                out = Json::object();
                ws();
                if (at < end && *at == '}') { ++at; }
                else
                    for (;;) {
                        ws();
                        std::string key;
                        if (!string(key)) { ok = false; break; }
                        ws();
                        if (at >= end || *at != ':') { ok = fail("expected ':'"); break; }
                        ++at;
                        Json v;
                        if (!value(v)) { ok = false; break; }
                        out.o.emplace_back(std::move(key), std::move(v));
                        ws();
                        if (at < end && *at == ',') { ++at; continue; }
                        if (at < end && *at == '}') { ++at; break; }
                        ok = fail("expected ',' or '}'");
                        break;
                    }
            } else if (c == '[') {
                ++at;
                out = Json::array();
                ws();
                if (at < end && *at == ']') { ++at; }
                else
                    for (;;) {
                        Json v;
                        if (!value(v)) { ok = false; break; }
                        out.a.push_back(std::move(v));
                        ws();
                        if (at < end && *at == ',') { ++at; continue; }
                        if (at < end && *at == ']') { ++at; break; }
                        ok = fail("expected ',' or ']'");
                        break;
                    }
            } else if (c == '"') {
                out = Json(std::string());
                ok = string(out.s);
            } else if (c == 't') {
                ok = lit("true");
                out = Json(true);
            } else if (c == 'f') {
                ok = lit("false");
                out = Json(false);
            } else if (c == 'n') {
                ok = lit("null");
                out = Json();
            } else {
                char* stop = nullptr;
                const std::string num(at, size_t(std::min<ptrdiff_t>(end - at, 40)));
                const double v = strtod(num.c_str(), &stop);
                if (stop == num.c_str()) ok = fail("bad JSON value");
                else {
                    at += stop - num.c_str();
                    out = Json(v);
                }
            }
            --depth;
            return ok;
        }
    };
};
