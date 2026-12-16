// The stage profile gives the existing model-box API a known object. The
// ordinary simulator still leaves the unimplemented type query at zero.
SIM_NATIVE(GET_ENTITY_TYPE) {
    if (g_stageMotionFixture && e && e->kind == 3 && e->model == sim_stage_motion::kModel)
        r[0] = uint64_t(e->kind);
}
