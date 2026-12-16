#include "shadows.hpp"

#include <algorithm>
#include <array>
#include <climits>
#include <cmath>
#include <cstring>
#include <functional>
#include <queue>
#include <vector>

namespace pipeline {
namespace {

int light(const uint8_t* p) { return (p[0] + 2 * p[1] + p[2] + 2) / 4; }

struct Cell {
  float red, blue;
  int level;
  bool smooth, clipped;
};

bool similar(Cell a, Cell b) {
  return std::abs(a.red - b.red) <= 0.10f && std::abs(a.blue - b.blue) <= 0.10f;
}

Cell sample(const Image& page, int x, int y, int step) {
  struct Bin {
    int count = 0, sum = 0, red = 0, blue = 0;
  };
  Bin bins[32]{};
  int count = 0, stride = step >= 8 ? 2 : 1;
  for (int j = y; j < std::min(y + step, page.height); j += stride) {
    for (int i = x; i < std::min(x + step, page.width); i += stride) {
      auto p = page.row(j) + 3 * i;
      int value = light(p);
      Bin& bin = bins[value / 8];
      bin.count++;
      bin.sum += value;
      bin.red += p[0];
      bin.blue += p[2];
      count++;
    }
  }
  auto quartile = [&](int n) {
    int b = 0, total = bins[0].count;
    while (4 * total < n * count) total += bins[++b].count;
    return b;
  };
  auto mean = [&](int b) { return (bins[b].sum + bins[b].count / 2) / bins[b].count; };
  int top = quartile(3), level = mean(top), low = mean(quartile(1));
  int red = 0, blue = 0, sum = 0;
  for (int b = top; b < 32; b++) {
    red += bins[b].red;
    blue += bins[b].blue;
    sum += bins[b].sum;
  }
  float scale = 1.f / std::max(sum, 1);
  return {red * scale, blue * scale, level, level - low <= 0.08f * level, low >= 250};
}

struct Grid {
  int w, h;
  std::vector<Cell> cells;

  template <typename F>
  void around(int k, int radius, F visit) const {
    int x = k % w, y = k / w;
    for (int j = std::max(y - radius, 0); j <= std::min(y + radius, h - 1); j++) {
      for (int i = std::max(x - radius, 0); i <= std::min(x + radius, w - 1); i++) visit(j * w + i);
    }
  }

  template <typename F>
  void adjacent(int k, F visit) const {
    if (k % w) visit(k - 1);
    if (k % w + 1 < w) visit(k + 1);
    if (k >= w) visit(k - w);
    if (k + w < w * h) visit(k + w);
  }

  void removeStrokes() {
    std::vector<int> peak(w * h);
    for (int k = 0; k < w * h; k++) {
      around(k, 1, [&](int i) { peak[k] = std::max(peak[k], cells[i].level); });
    }
    for (int k = 0; k < w * h; k++) {
      int level = 255;
      around(k, 1, [&](int i) { level = std::min(level, peak[i]); });
      cells[k].level = level;
    }
  }
};

Cell reference(const Grid& grid) {
  std::array<int, 256> levels{};
  int count = 0;
  for (auto c : grid.cells) {
    if (!c.clipped) {
      levels[c.level]++;
      count++;
    }
  }
  if (!count) return {};
  int level = 0, total = levels[0];
  while (100 * total < 85 * count) total += levels[++level];
  Cell ref{};
  ref.level = level;
  for (auto c : grid.cells) {
    if (!c.clipped && c.level == level) {
      ref.red += c.red;
      ref.blue += c.blue;
    }
  }
  ref.red /= levels[level];
  ref.blue /= levels[level];
  return ref;
}

// Zero means content. A negative value is a dark paper cell that still needs a check.
bool findShadows(const Grid& grid, Cell ref, std::vector<float>& field) {
  int w = grid.w, n = w * grid.h;
  int lit = 0;
  for (int i = 0; i < n; i++) {
    Cell c = grid.cells[i];
    if (!c.smooth || c.clipped || !similar(c, ref) || c.level < 0.25f * ref.level) continue;
    if (c.level >= 0.85f * ref.level) {
      field[i] = 1;
      lit++;
    } else {
      field[i] = -1;
    }
  }
  if (lit < 0.19f * n) return false;

  bool found = false;
  std::vector<int> group, levels;
  for (int start = 0; start < n; start++) {
    if (field[start] != -1) continue;
    group.assign(1, start);
    field[start] = -2;
    levels.clear();
    int boundary = 0, hard = 0;
    for (size_t j = 0; j < group.size(); j++) {
      int k = group[j], value = grid.cells[k].level;
      levels.push_back(value);
      bool edge = false, sharp = false;
      grid.adjacent(k, [&](int i) {
        if (field[i] == -1) {
          group.push_back(i);
          field[i] = -2;
        }
        if (field[i] < 0) return;
        edge = true;
        int other = i + (i - k);
        if (other < 0 || other >= n || (std::abs(i - k) == 1 && other / w != k / w)) return;
        if (field[other] == 1 && grid.cells[other].level > 1.2f * value) sharp = true;
      });
      boundary += edge;
      hard += sharp;
    }
    std::sort(levels.begin(), levels.end());
    int size = levels.size();
    bool flat = levels[9 * size / 10] - levels[size / 10] <= 0.38f * levels[size / 2];
    // Use the same area limit at the page edge. Small dark patches can be print.
    bool large = size >= 0.04f * n;
    bool accept = (hard < 0.30f * boundary && size >= 0.005f * n) || (flat && large);
    for (int k : group) field[k] = accept ? float(grid.cells[k].level) / ref.level : 0;
    // A soft patch alone is not sufficient. Find at least one large, flat
    // area with a clear edge or a large decrease in the light level.
    if (flat && large && (hard > 0.02f * boundary || levels[size / 2] <= 0.60f * ref.level)) found = true;
  }
  return found;
}

// Use the nearest paper by path cost. It costs more to cross a possible shadow edge.
void fillContent(const Grid& grid, std::vector<float>& field) {
  using Step = std::pair<int, int>;
  std::priority_queue<Step, std::vector<Step>, std::greater<Step>> queue;
  std::vector<int> distance(field.size(), INT_MAX);
  for (int k = 0; k < grid.w * grid.h; k++) {
    if (!field[k]) continue;
    distance[k] = 0;
    bool edge = false;
    grid.adjacent(k, [&](int i) {
      if (!field[i]) edge = true;
    });
    if (edge) queue.emplace(0, k);
  }
  while (!queue.empty()) {
    auto [cost, k] = queue.top();
    queue.pop();
    if (cost != distance[k]) continue;
    grid.adjacent(k, [&](int i) {
      if (distance[i] <= cost + 1) return;
      Cell a = grid.cells[k], b = grid.cells[i];
      float ratio = float(std::min(a.level, b.level)) / std::max({1, a.level, b.level});
      float shadow = field[k];
      if (shadow == 1 && ratio < 0.85f) {
        grid.around(k, 2, [&](int j) {
          if (distance[j] == 0) shadow = std::min(shadow, field[j]);
        });
      }
      int next = cost + 1;
      if (shadow < 1 && similar(a, b) && std::abs(ratio - shadow) <= 0.15f * shadow) next += 20;
      if (next >= distance[i]) return;
      distance[i] = next;
      field[i] = field[k];
      queue.emplace(next, i);
    });
  }
}

void smooth(const Grid& grid, std::vector<float>& field) {
  std::vector<float> median(field.size());
  for (int k = 0; k < grid.w * grid.h; k++) {
    float values[9];
    int n = 0;
    grid.around(k, 1, [&](int i) { values[n++] = field[i]; });
    std::nth_element(values, values + n / 2, values + n);
    median[k] = values[n / 2];
  }
  for (int k = 0; k < grid.w * grid.h; k++) {
    float sum = 0;
    int count = 0;
    grid.around(k, 1, [&](int i) {
      if (std::abs(median[k] - median[i]) <= 0.1f * median[k]) {
        sum += median[i];
        count++;
      }
    });
    field[k] = std::clamp(count / sum, 1.f, 4.f);
  }
}

// Keep the input rows above the current strip. The output must not change the
// estimate for the next tile. Work on one tile and its margin at a time.
class Edge {
  int r, margin, side;
  std::vector<uint8_t> rows, a, b;

  template <bool maximum>
  void filter(int first, int last, int stride, int start, int end) {
    for (int y = start; y < end; y++) {
      for (int x = first; x < last; x++) {
        int k = y * side + x;
        uint8_t value = a[k];
        for (int d = 1; d <= r; d++) {
          auto left = a[k - d * stride], right = a[k + d * stride];
          if (maximum) value = std::max(value, std::max(left, right));
          else value = std::min(value, std::min(left, right));
        }
        b[k] = value;
      }
    }
    a.swap(b);
  }

 public:
  Edge(int radius, int step, int width)
      : r(radius), margin(2 * r), side(step + 2 * margin),
        rows(size_t(side) * width), a(side * side), b(side * side) {}

  void read(const Image& page, int y, int step) {
    int width = page.width;
    if (y) {
      std::memmove(rows.data(), rows.data() + step * width, size_t(2 * margin) * width);
    }
    for (int j = y ? 2 * margin : 0; j < side; j++) {
      auto p = page.row(std::clamp(y + j - margin, 0, page.height - 1));
      for (int x = 0; x < width; x++) rows[j * width + x] = light(p + 3 * x);
    }
  }

  void close(int x, int y, int width, int height) {
    for (int j = 0; j < side; j++) {
      for (int i = 0; i < side; i++) {
        a[j * side + i] = rows[j * width + std::clamp(x + i - margin, 0, width - 1)];
      }
    }
    // A box blur mixes the two sides of a hard edge. Close the input directly.
    filter<true>(r, side - r, 1, 0, side);
    filter<true>(r, side - r, side, r, side - r);
    // Do not extend a stroke at the page boundary into the minimum filter.
    if (x < r || y < r || x + side - margin > width || y + side - margin > height) {
      for (int j = r; j < side - r; j++) {
        for (int i = r; i < side - r; i++) {
          if (x + i - margin < 0 || y + j - margin < 0 ||
              x + i - margin >= width || y + j - margin >= height) a[j * side + i] = 255;
        }
      }
    }
    filter<false>(margin, side - margin, 1, r, side - r);
    filter<false>(margin, side - margin, side, margin, side - margin);
  }

  int level(int x, int y) const { return a[(y + margin) * side + x + margin]; }
};

struct GainRange {
  float low, high;

  float at(float scale) const { return std::clamp(scale, low, high); }
};

void apply(Image& page, const Grid& grid, int step, Cell ref, const std::vector<float>& gain) {
  int w = grid.w, h = grid.h;
  // A fixed range gives the cell gain. Near a shadow edge, let the paper
  // level at the pixel select the gain within the local limits.
  std::vector<GainRange> ranges(w * h);
  for (int k = 0; k < w * h; k++) {
    ranges[k] = {gain[k], gain[k]};
    if (grid.cells[k].clipped || !similar(grid.cells[k], ref)) continue;
    float low = 4, high = 1;
    auto include = [&](int i) {
      low = std::min(low, gain[i]);
      high = std::max(high, gain[i]);
    };
    grid.around(k, 1, include);
    bool inner = high > 1.10f * low;
    grid.around(k, 2, include);
    if (high <= 1.10f * low) continue;
    // If only the outer ring sees the edge, keep the limits near the cell
    // gain. This prevents a large change in the ink level at the border.
    if (!inner) {
      low = (low + 3 * gain[k]) * 0.25f;
      high = (high + 3 * gain[k]) * 0.25f;
    }
    ranges[k] = {low, high};
  }

  Edge edge(std::clamp(std::max(page.width, page.height) / 320, 4, 32), step, page.width);
  for (int by = 0; by < h; by++) {
    int y0 = by * step;
    edge.read(page, y0, step);
    for (int bx = 0; bx < w; bx++) {
      int k = by * w + bx, x0 = bx * step;
      if (grid.cells[k].clipped) continue;
      bool band = false, active = false;
      grid.around(k, 1, [&](int i) {
        band |= ranges[i].high > ranges[i].low;
        active |= ranges[i].high > 1;
      });
      if (!active) continue;
      if (band) edge.close(x0, y0, page.width, page.height);
      for (int y = y0; y < std::min(page.height, y0 + step); y++) {
        float v = (y - y0 + 0.5f) / step - 0.5f;
        int next = std::clamp(by + (v < 0 ? -1 : 1), 0, h - 1);
        auto p = page.row(y) + 3 * x0;
        for (int x = x0; x < std::min(page.width, x0 + step); x++, p += 3) {
          float u = (x - x0 + 0.5f) / step - 0.5f;
          int other = std::clamp(bx + (u < 0 ? -1 : 1), 0, w - 1);
          // Use the same pixel for all four limits. Interpolate the gains,
          // not the paper levels, to keep a sharp edge and a smooth band border.
          float local = band ? float(ref.level) / std::max(1, edge.level(x - x0, y - y0)) : 1;
          auto vertical = [&](int i) {
            float top = ranges[by * w + i].at(local);
            return top + std::abs(v) * (ranges[next * w + i].at(local) - top);
          };
          float centre = vertical(bx);
          float scale = centre + std::abs(u) * (vertical(other) - centre);
          scale = std::min(scale, 255.f / std::max({1, int(p[0]), int(p[1]), int(p[2])}));
          for (int c = 0; c < 3; c++) p[c] = int(p[c] * scale + 0.5f);
        }
      }
    }
  }
}

}  // namespace

void correctShadows(Image& page) {
  int step = std::clamp(std::max(page.width, page.height) / 256, 4, 16);
  int w = (page.width + step - 1) / step, h = (page.height + step - 1) / step;
  if (w < 3 || h < 3) return;
  Grid grid{w, h, {}};
  grid.cells.reserve(w * h);
  for (int y = 0; y < page.height; y += step) {
    for (int x = 0; x < page.width; x += step) grid.cells.push_back(sample(page, x, y, step));
  }
  grid.removeStrokes();
  Cell ref = reference(grid);
  std::vector<float> field(w * h);
  if (!ref.level || !findShadows(grid, ref, field)) return;
  fillContent(grid, field);
  smooth(grid, field);
  apply(page, grid, step, ref, field);
}

}  // namespace pipeline
