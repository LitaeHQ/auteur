// Auteur - a small JSON value: enough for one request or response per line. No dependencies.
#pragma once
#include <algorithm>
#include <charconv>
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
    mutable bool read = false;  // somebody asked for this field: what nobody asked for was not used (auteur.cpp)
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
            if (kv.first == key) { kv.second.read = true; return &kv.second; }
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
        const char* data = in.data();
        const size_t len = in.size();
        size_t i = 0;
        while (i < len) {
            const size_t start = i;
            while (i < len) {
                const unsigned char c = static_cast<unsigned char>(data[i]);
                if (c < 0x20 || c == '"' || c == '\\') break;
                ++i;
            }
            if (i > start) out.append(data + start, i - start);
            if (i >= len) break;
            const unsigned char c = static_cast<unsigned char>(data[i++]);
            switch (c) {
            case '"': out.append("\\\"", 2); break;
            case '\\': out.append("\\\\", 2); break;
            case '\n': out.append("\\n", 2); break;
            case '\r': out.append("\\r", 2); break;
            case '\t': out.append("\\t", 2); break;
            default: {
                static const char kHex[] = "0123456789abcdef";
                char b[6] = {'\\', 'u', '0', '0', kHex[(c >> 4) & 0xF], kHex[c & 0xF]};
                out.append(b, 6);
                break;
            }
            }
        }
        out += '"';
    }
    void write(std::string& out) const {
        switch (t) {
        case Null: out.append("null", 4); break;
        case Bool: b ? out.append("true", 4) : out.append("false", 5); break;
        case Num: {
            char buf[40];
            if (!std::isfinite(n)) { out.append("null", 4); break; }
            if (n == std::floor(n) && std::fabs(n) < 9.0e15) {
                const long long iv = static_cast<long long>(n);
                auto res = std::to_chars(buf, buf + sizeof buf, iv);
                if (res.ec == std::errc()) { out.append(buf, size_t(res.ptr - buf)); break; }
                const int k = snprintf(buf, sizeof buf, "%.0f", n);
                if (k > 0) out.append(buf, size_t(k));
            } else {
                auto res = std::to_chars(buf, buf + sizeof buf, n, std::chars_format::general, 9);
                if (res.ec == std::errc()) { out.append(buf, size_t(res.ptr - buf)); break; }
                const int k = snprintf(buf, sizeof buf, "%.9g", n);
                if (k > 0) out.append(buf, size_t(k));
            }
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
        out.reserve(256);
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
                const char* run = at;
                while (at < end && *at != '"' && *at != '\\') ++at;
                if (at > run) out.append(run, size_t(at - run));
                if (at >= end || *at == '"') break;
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
            } else if (c == '-' || (c >= '0' && c <= '9')) {
                double v = 0;
                auto res = std::from_chars(at, end, v);
                if (res.ec != std::errc() || res.ptr == at) ok = fail("bad JSON value");
                else {
                    at = res.ptr;
                    out = Json(v);
                }
            } else {
                ok = fail("bad JSON value");
            }
            --depth;
            return ok;
        }
    };
};
