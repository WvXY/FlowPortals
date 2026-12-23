// Small, synchronous ABI for the same unmodified CDT library as PythonCDT.
// Source and license: see public/CDT-NOTICE.txt.
#include <CDT.h>
#include <cstdint>
#include <vector>

namespace {
// Studio limits a planarized drawing to 128 constraints. There are at most
// twice as many endpoints, and strictly fewer than 2N interior triangles.
constexpr unsigned maxEdges = 128, maxVertices = maxEdges * 2;
double points[maxVertices][2];
uint32_t walls[maxEdges][2];
uint32_t faces[2 * maxVertices][3];
}

extern "C" {
double* pointBuffer() { return &points[0][0]; }
uint32_t* wallBuffer() { return &walls[0][0]; }
uint32_t* faceBuffer() { return &faces[0][0]; }

int triangulate(unsigned n, unsigned m) {
    if (n < 3 || n > maxVertices || m > maxEdges) return -1;
    std::vector<CDT::V2d<double>> vertices;
    std::vector<CDT::Edge> edges;
    for (unsigned i = 0; i < n; ++i)
        vertices.emplace_back(points[i][0], points[i][1]);
    for (unsigned i = 0; i < m; ++i) {
        const auto a = walls[i][0], b = walls[i][1];
        if (a >= n || b >= n || a == b) return -1;
        edges.emplace_back(a, b);
    }
    CDT::Triangulation<double> mesh(CDT::VertexInsertionOrder::AsProvided,
                                    CDT::IntersectingConstraintEdges::TryResolve, 0.0);
    mesh.insertVertices(vertices);
    mesh.insertEdges(edges);
    mesh.eraseOuterTriangles();
    // The caller already split all intersections and needs original vertex IDs.
    if (mesh.vertices.size() != n || mesh.triangles.size() > 2 * maxVertices) return -1;
    for (unsigned i = 0; i < mesh.triangles.size(); ++i)
        for (unsigned j = 0; j < 3; ++j)
            faces[i][j] = mesh.triangles[i].vertices[j];
    return static_cast<int>(mesh.triangles.size());
}
}
